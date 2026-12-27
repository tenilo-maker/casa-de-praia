// Entrada por código enviado ao e-mail. Só recebe código quem já está cadastrado ou tem convite válido.
import { createClient } from "npm:@supabase/supabase-js@2.110.0";
import nodemailer from "npm:nodemailer@7.0.11";

const client = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const admin = client();
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
class Fail extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const must = <T>({ data, error }: { data: T; error: { message: string } | null }): T => { if (error) throw new Error(error.message); return data; };
const sha = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, "0")).join("");

type Row = Record<string, any>;
function mail(v: unknown) {
  const e = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (e.length > 120 || !/^[a-z0-9._%+'-]+@([a-z0-9-]+\.)+[a-z0-9-]{2,}$/.test(e)) throw new Fail("Confira o e-mail.");
  return e;
}
const mask = (e: string) => e.replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + "•".repeat(Math.min(6, Math.max(2, b.length))) + c);

async function byLink(code: unknown): Promise<Row> {
  const h = await sha(typeof code === "string" ? code.trim().slice(0, 100) : "");
  const i = must(await admin.from("invites").select("*").eq("code_hash", h).gt("expires_at", new Date().toISOString()).maybeSingle());
  if (!i) throw new Fail("Este convite já foi usado ou venceu. Se você já entrou uma vez, use o seu e-mail. Se não, peça outro convite.", 403);
  return i;
}

// Decide para quem vai o código. Sem convite, só vale e-mail já cadastrado.
async function target(b: Row): Promise<{ email: string; user: string | null; invite: string | null } | null> {
  if (b.invite) {
    const i = await byLink(b.invite), email = i.email ?? mail(b.email);
    if (!i.email) {
      const [c, o] = await Promise.all([
        admin.from("contacts").select("user_id").eq("email", email).maybeSingle(),
        admin.from("invites").select("username").eq("email", email).gt("expires_at", new Date().toISOString()).maybeSingle(),
      ]);
      if (must(c) || must(o)) throw new Fail("Esse e-mail já é de outra pessoa. Use o seu.");
    }
    return { email, user: null, invite: i.username };
  }
  const email = mail(b.email);
  const c = must(await admin.from("contacts").select("user_id, members(active)").eq("email", email).maybeSingle()) as Row | null;
  if (c) return c.members?.active ? { email, user: c.user_id, invite: null } : null;
  const i = must(await admin.from("invites").select("username").eq("email", email).gt("expires_at", new Date().toISOString()).maybeSingle());
  return i ? { email, user: null, invite: i.username } : null;
}

// Guarda o e-mail informado por quem abriu o convite. O que o administrador definiu não muda por aqui.
async function setMail(b: Row) {
  const i = await byLink(b.invite), email = mail(b.email);
  if (i.email && !i.email_self) throw new Fail("O e-mail deste convite foi definido por quem administra o aplicativo.");
  const taken = new Fail("Esse e-mail já é de outra pessoa. Use o seu.");
  if (must(await admin.from("contacts").select("user_id").eq("email", email).maybeSingle())) throw taken;
  must(await admin.from("invites").delete().eq("email", email).lt("expires_at", new Date().toISOString()).neq("username", i.username));
  if (email !== i.email) must(await admin.from("login_codes").delete().eq("invite", i.username));
  const { error } = await admin.from("invites").update({ email, email_self: true }).eq("code_hash", i.code_hash);
  if (error?.code === "23505") throw taken;
  if (error) throw new Error(error.message);
  return { email: mask(email), own: true };
}

async function deliver(to: string, code: string) {
  const user = Deno.env.get("GMAIL_USER")?.trim(), pass = Deno.env.get("GMAIL_PASS")?.replace(/\s/g, "");
  if (!user || !pass) throw new Fail("O envio de e-mail ainda não foi configurado.", 503);
  const house = must(await admin.from("house").select("name").eq("id", 1).maybeSingle())?.name ?? "Casa";
  const nice = code.slice(0, 3) + " " + code.slice(3);
  const t = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000 });
  try {
    await t.sendMail({
      from: { name: house.replace(/[\r\n"<>]/g, " "), address: user }, to,
      subject: `${nice} é o seu código de entrada`,
      text: `Seu código para entrar no aplicativo ${house}: ${nice}\n\nEle vale por 10 minutos. Não passe este código a ninguém.\nSe você não pediu, ignore este e-mail.`,
    });
  } catch (e) {
    console.error("smtp", (e as Row).code, (e as Row).responseCode);
    throw new Fail("Não consegui enviar o e-mail. Tente de novo em alguns minutos.", 502);
  } finally { t.close(); }
}

// quem pede: serve só para limitar pedidos; guarda o resumo, não o endereço
const origin = (req: Request) =>
  sha((req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "?").trim() + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));

async function send(b: Row, req: Request) {
  const t = await target(b), email = t?.email ?? mail(b.email);
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
  // e-mail desconhecido segue o mesmo caminho e os mesmos limites, para não revelar quem usa o aplicativo
  const id = must(await admin.rpc("new_code", {
    p_email: email, p_hash: t ? await sha(email + ":" + code) : "", p_user: t?.user ?? null, p_invite: t?.invite ?? null, p_ip: await origin(req),
  }));
  if (!id) throw new Fail("Já foram pedidos códigos há pouco. Confira também o spam e espere um pouco antes de pedir outro.", 429);
  if (b.invite) await deliver(email, code);
  else if (t) {
    const job = deliver(email, code).catch((e) => console.error("deliver", (e as Error).message));
    const rt = (globalThis as Row).EdgeRuntime;
    if (rt?.waitUntil) rt.waitUntil(job); else await job;
  }
  return { ok: true, id, to: b.invite ? mask(email) : undefined };
}

async function accept(username: string, email: string): Promise<string> {
  const i = must(await admin.from("invites").delete().eq("username", username).gt("expires_at", new Date().toISOString()).select())?.[0] as Row | undefined;
  if (!i) throw new Fail("Este convite já foi usado ou venceu. Peça outro.", 403);
  let id: string | undefined;
  try {
    // endereço interno e senha aleatória que ninguém conhece: só se entra por código
    const { data, error } = await admin.auth.admin.createUser({ email: `${i.username}-${hex(6)}@casa.example`, password: hex(32), email_confirm: true });
    if (error || !data.user) throw new Error(error?.message);
    id = data.user.id;
    must(await admin.from("members").insert({ user_id: id, username: i.username, name: i.name, role: i.role, partner_id: i.partner_id }));
    must(await admin.from("contacts").insert({ user_id: id, email }));
    return id;
  } catch (e) {
    console.error("accept", (e as Error).message);
    if (id) await admin.auth.admin.deleteUser(id);
    await admin.from("invites").insert(i);
    throw new Fail("Não consegui concluir o cadastro. Peça outro código.", 500);
  }
}

async function verify(b: Row) {
  const email = b.invite ? (await byLink(b.invite)).email ?? mail(b.email) : mail(b.email);
  const code = String(b.code ?? "").replace(/\D/g, ""), rid = String(b.id ?? "");
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(rid)) throw new Fail("Peça outro código.", 403);
  const row = must(await admin.rpc("take_code", { p_id: rid, p_email: email, p_hash: await sha(email + ":" + code) }))?.[0] as Row | undefined;
  if (!row) throw new Fail("Código incorreto ou vencido. Depois de 5 erros, peça outro.", 403);
  const id = row.user_id ?? (row.invite ? await accept(row.invite, email) : null);
  if (!id) throw new Fail("Peça outro código.", 403);
  const m = must(await admin.from("members").select("active").eq("user_id", id).maybeSingle());
  if (!m?.active) throw new Fail("Seu acesso está bloqueado. Fale com quem administra o aplicativo.", 403);
  const { data: u } = await admin.auth.admin.getUserById(id);
  const { data: l, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: u.user!.email! });
  if (error) throw error;
  // cliente separado, para a sessão da pessoa não se misturar com a do servidor
  const { data: s, error: e2 } = await client().auth.verifyOtp({ type: "magiclink", token_hash: l.properties.hashed_token });
  if (e2 || !s.session) throw e2 ?? new Error("sem sessão");
  // só sessões registradas aqui valem; é o que permite derrubar um aparelho perdido
  const sid = JSON.parse(atob(s.session.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).session_id;
  must(await admin.from("logins").insert({ session_id: sid, user_id: id }));
  return { id, access_token: s.session.access_token, refresh_token: s.session.refresh_token };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Método inválido." }, 405);
  try {
    const raw = await req.text();
    if (raw.length > 5000) throw new Fail("Pedido inválido.", 413);
    let b: Row = {};
    try { b = Object(JSON.parse(raw)); } catch { /* pedido inválido abaixo */ }
    if (b.action === "invite") { const i = await byLink(b.invite); return reply({ name: i.name, email: i.email ? mask(i.email) : null, own: !!i.email_self }); }
    if (b.action === "email") return reply(await setMail(b));
    if (b.action === "send") return reply(await send(b, req));
    if (b.action === "verify") return reply(await verify(b));
    throw new Fail("Pedido inválido.");
  } catch (e) {
    if (e instanceof Fail) return reply({ error: e.message }, e.status);
    console.error(e);
    return reply({ error: "Algo falhou. Tente de novo." }, 500);
  }
});
