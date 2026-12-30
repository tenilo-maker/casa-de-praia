// Envia os avisos de celular e, nas reservas, também o e-mail. Só o banco (com o segredo) manda avisos; cada pessoa pode pedir um teste no próprio aparelho.
import { createClient } from "npm:@supabase/supabase-js@2.110.0";
import webpush from "npm:web-push@3.6.7";
import nodemailer from "npm:nodemailer@7.0.11";

// endereço do aplicativo nos e-mails; se mudar de domínio, basta criar o segredo SITE_URL
const SITE = (Deno.env.get("SITE_URL")?.trim() || "https://tenilo-maker.github.io/casa-de-praia/").replace(/\/*$/, "/");

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Row = Record<string, any>;
type Msg = { title: string; body: string; url: string };
type Keys = { publicKey: string; privateKey: string };

// As chaves nascem aqui na primeira chamada e nunca saem do servidor.
async function config(): Promise<{ secret: string; vapid: Keys }> {
  const read = async () => {
    const { data, error } = await admin.from("push_config").select("hook_secret, vapid").eq("id", 1).single();
    if (error) throw error;
    return data;
  };
  let c = await read();
  if (!c.vapid) {
    await admin.from("push_config").update({ vapid: webpush.generateVAPIDKeys() }).eq("id", 1).is("vapid", null);
    c = await read();
  }
  return { secret: c.hook_secret, vapid: c.vapid };
}

const day = (s: string) => s.slice(8, 10) + "/" + s.slice(5, 7);
const cut = (s: string, n = 140) => s.length > n ? s.slice(0, n - 1) + "…" : s;
const brl = (c: number) => (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const TITLE: Record<string, string> = { INSERT: "Nova reserva", UPDATE: "Reserva alterada", DELETE: "Reserva cancelada" };

function messages(table: string, op: string, rows: Row[], name: (id: string) => string): Msg[] {
  if (table === "reservations") {
    return rows.map((r) => ({
      title: TITLE[op] ?? "Reserva",
      body: `${name(r.who)}, de ${day(r.from)} a ${day(r.to)}` + (r.old ? `. Antes: ${r.old.who === r.who ? "" : name(r.old.who) + ", "}${day(r.old.from)} a ${day(r.old.to)}` : ""),
      url: "#calendario",
    }));
  }
  if (table === "expenses" && op === "INSERT") {
    // várias de uma vez só acontecem no reembolso: um aviso só, com o total
    if (rows.length > 1) return [{ title: `Reembolso ao zelador: ${rows.length} notas`, body: `${brl(rows.reduce((s, r) => s + r.cents, 0))}, pago por ${name(rows[0].paid)}`, url: "#despesas" }];
    return rows.map((r) => ({ title: "Nova despesa", body: cut(`${r.desc}: ${brl(r.cents)}, paga por ${name(r.paid)}`), url: "#despesas" }));
  }
  if (table === "notes" && op === "INSERT") {
    const m = rows.filter((r) => r.kind === "rmb").map((r) => ({ title: "Reembolso pedido", body: cut(`${r.author ? r.author + ": " : ""}${r.text}, ${brl(r.cents)}`), url: "#notas" }));
    return m.concat(([["buy", "Para comprar"], ["fix", "Para arrumar"]] as const).flatMap(([k, t]) => {
      const l = rows.filter((r) => r.kind === k).map((r) => String(r.text));
      return l.length ? [{ title: l.length > 1 ? `${t}: ${l.length} itens` : t, body: cut(l.join(", ")), url: "#notas" }] : [];
    }));
  }
  return [];
}

async function send(subs: Row[], msgs: Msg[], vapid: Keys) {
  const out = await Promise.all(subs.flatMap((s) => msgs.map(async (m) => {
    try {
      const d = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(m), {
        vapidDetails: { subject: "https://tenilo-maker.github.io/casa-de-praia/", ...vapid },
        TTL: 86400,
      });
      const r = await fetch(d.endpoint, { method: "POST", headers: d.headers as HeadersInit, body: d.body, signal: AbortSignal.timeout(10000), redirect: "error" });
      await r.body?.cancel();
      // aparelho que desinstalou ou desativou: sai da lista
      if (r.status === 404 || r.status === 410) await admin.from("push_subs").delete().eq("endpoint", s.endpoint);
      else if (!r.ok) console.error("push", new URL(s.endpoint).host, r.status);
      return r.ok;
    } catch (e) {
      console.error("push", (e as Error).message);
      return false;
    }
  })));
  return { sent: out.filter(Boolean).length, failed: out.filter((x) => !x).length };
}

const long = (s: string) => new Date(s + "T12:00:00Z").toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// Um e-mail separado para cada pessoa, para ninguém ver o endereço dos outros. Falha aqui só fica no registro: a reserva já está salva.
async function mailAll(b: Row, name: (id: string) => string) {
  const user = Deno.env.get("GMAIL_USER")?.trim(), pass = Deno.env.get("GMAIL_PASS")?.replace(/\s/g, "");
  if (!user || !pass) return console.error("mail", "sem configuração");
  const [mem, h] = await Promise.all([
    admin.from("members").select("user_id, name, contacts(email)").eq("active", true),
    admin.from("house").select("name").eq("id", 1).maybeSingle(),
  ]);
  if (mem.error) throw mem.error;
  const house = h.data?.name ?? "Casa", by = mem.data.find((m) => m.user_id === b.actor)?.name;
  const to = mem.data.map((m) => { const c = m.contacts as Row | Row[] | null; return (Array.isArray(c) ? c[0] : c)?.email as string | undefined; }).filter((x) => !!x) as string[];
  const did = ({ INSERT: "Registrada", UPDATE: "Alterada", DELETE: "Cancelada" } as Row)[b.op];
  const link = SITE + "#calendario", t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, pool: true, maxConnections: 2, auth: { user, pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  try {
    for (const r of b.rows as Row[]) {
      const n = Math.round((Date.parse(r.to) - Date.parse(r.from)) / 864e5), o = r.old;
      const lines: [string, string][] = [["Reserva de", name(r.who)], ["Chegada", long(r.from)], ["Saída", long(r.to)], ["Duração", n === 1 ? "1 noite" : n + " noites"]];
      if (o) lines.push(["Antes era", `${o.who === r.who ? "" : name(o.who) + ", "}${long(o.from)} a ${long(o.to)}`]);
      if (by) lines.push([did + " por", by]);
      const year = r.to.slice(0, 4), title = `${TITLE[b.op]} na ${house}`;
      const msg = {
        from: { name: house.replace(/[\r\n"<>]/g, " "), address: user },
        subject: `${TITLE[b.op]}: ${name(r.who)}, ${day(r.from)} a ${day(r.to)}/${year}`,
        text: `${title}\n\n${lines.map(([a, v]) => `${a}: ${v}`).join("\n")}\n\nVer o calendário: ${link}\n`,
        html: `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#12302b;max-width:560px"><h2 style="font-size:20px;margin:0 0 12px">${esc(title)}</h2>`
          + lines.map(([a, v]) => `<p style="margin:4px 0"><span style="color:#4d6660">${a}:</span> ${esc(v)}</p>`).join("")
          + `<p style="margin:18px 0"><a href="${esc(link)}" style="display:inline-block;background:#17695b;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:12px">Ver o calendário</a></p></div>`,
      };
      await Promise.all(to.map(async (addr) => {
        for (let i = 0; i < 2; i++) {
          try { await t.sendMail({ ...msg, to: addr }); return; }
          catch (e) {
            console.error("mail", (e as Row).code, (e as Row).responseCode);
            // só repete se nem chegou a conectar; depois disso, repetir poderia duplicar
            if ((e as Row).command !== "CONN") return;
          }
        }
      }));
    }
  } finally { t.close(); }
}

async function fromDatabase(b: Row, vapid: Keys) {
  // despesa e pedido de reembolso nunca vão para o zelador; quem lançou não recebe o próprio aviso
  const roles = b.table === "expenses" || (b.table === "notes" && (b.rows ?? []).some((r: Row) => r.kind === "rmb")) ? ["admin", "socio"] : ["admin", "socio", "zelador"];
  const [mem, par] = await Promise.all([
    admin.from("members").select("user_id").eq("active", true).in("role", roles),
    admin.from("partners").select("id, name"),
  ]);
  if (mem.error || par.error) throw mem.error ?? par.error;
  const who = (id: string) => par.data.find((p) => p.id === id)?.name ?? "Sócio";
  if (b.table === "reservations" && b.rows?.length && TITLE[b.op]) {
    const job = mailAll(b, who).catch((e) => console.error("mail", (e as Error).message)), rt = (globalThis as Row).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(job); else await job;
  }
  const ids = mem.data.map((m) => m.user_id).filter((id) => id !== b.actor);
  const msgs = messages(b.table, b.op, b.rows ?? [], who);
  if (!ids.length || !msgs.length) return { sent: 0, failed: 0 };
  const { data, error } = await admin.from("push_subs").select("*").in("user_id", ids).gt("expires_at", new Date().toISOString());
  if (error) throw error;
  return send(data, msgs, vapid);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Método inválido." }, 405);
  try {
    const { secret, vapid } = await config();
    const b = await req.json().catch(() => ({})) as Row;
    if (req.headers.get("x-casa-secret") === secret) return reply(await fromDatabase(b, vapid));
    if (b.action === "key") return reply({ key: vapid.publicKey });
    if (b.action === "test") {
      const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      const { data } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
      if (!data.user) return reply({ error: "Entre de novo." }, 401);
      const { data: subs, error } = await admin.from("push_subs").select("*").eq("user_id", data.user.id).eq("endpoint", String(b.endpoint));
      if (error) throw error;
      return reply(await send(subs, [{ title: "Avisos ativados", body: "Este aparelho vai receber as novidades da casa.", url: "#calendario" }], vapid));
    }
    return reply({ error: "Pedido inválido." }, 403);
  } catch (e) {
    console.error(e);
    return reply({ error: "Algo falhou. Tente de novo." }, 500);
  }
});
