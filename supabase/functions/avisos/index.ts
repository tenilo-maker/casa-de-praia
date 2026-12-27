// Envia os avisos de celular. Só o banco (com o segredo) manda avisos; cada pessoa pode pedir um teste no próprio aparelho.
import { createClient } from "npm:@supabase/supabase-js@2.110.0";
import webpush from "npm:web-push@3.6.7";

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

function messages(table: string, op: string, rows: Row[], name: (id: string) => string): Msg[] {
  if (table === "reservations") {
    return rows.map((r) => ({
      title: op === "DELETE" ? "Reserva cancelada" : "Nova reserva",
      body: `${name(r.who)}, de ${day(r.from)} a ${day(r.to)}`,
      url: "#calendario",
    }));
  }
  if (table === "expenses" && op === "INSERT") {
    return rows.map((r) => ({ title: "Nova despesa", body: cut(`${r.desc}: ${brl(r.cents)}, paga por ${name(r.paid)}`), url: "#despesas" }));
  }
  if (table === "notes" && op === "INSERT") {
    return ([["buy", "Para comprar"], ["fix", "Para arrumar"]] as const).flatMap(([k, t]) => {
      const l = rows.filter((r) => r.kind === k).map((r) => String(r.text));
      return l.length ? [{ title: l.length > 1 ? `${t}: ${l.length} itens` : t, body: cut(l.join(", ")), url: "#notas" }] : [];
    });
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

async function fromDatabase(b: Row, vapid: Keys) {
  // despesa nunca vai para o zelador; quem lançou não recebe o próprio aviso
  const roles = b.table === "expenses" ? ["admin", "socio"] : ["admin", "socio", "zelador"];
  const [mem, par] = await Promise.all([
    admin.from("members").select("user_id").eq("active", true).in("role", roles),
    admin.from("partners").select("id, name"),
  ]);
  if (mem.error || par.error) throw mem.error ?? par.error;
  const ids = mem.data.map((m) => m.user_id).filter((id) => id !== b.actor);
  const msgs = messages(b.table, b.op, b.rows ?? [], (id) => par.data.find((p) => p.id === id)?.name ?? "Sócio");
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
