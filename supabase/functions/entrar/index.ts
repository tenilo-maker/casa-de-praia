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
  if (e.length > 120 || !/^[^@\s<>,;:"]+@[^@\s<>,;:"]+\.[^@\s<>,;:"]+$/.test(e)) throw new Fail("Confira o e-mail.");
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
        admin.from("invites").select("username").eq("email", email).maybeSingle(),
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

async function send(b: Row) {
  const t = await target(b);
  // a resposta é a mesma para e-mail desconhecido, para não revelar quem usa o aplicativo
  if (t) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
    const ok = must(await admin.rpc("new_code", { p_email: t.email, p_hash: await sha(t.email + ":" + code), p_user: t.user, p_invite: t.invite }));
    if (!ok) throw new Fail("Já enviei um código há pouco. Confira também o spam e espere um pouco antes de pedir outro.", 429);
    try { await deliver(t.email, code); } catch (e) {
      // o que não saiu não conta no limite de envios
      await admin.from("login_codes").delete().eq("email", t.email);
      throw e;
    }
  }
  return { ok: true, to: b.invite && t ? mask(t.email) : undefined };
}

async function accept(username: string, email: string): Promise<string> {
  const i = must(await admin.from("invites").delete().eq("username", username).gt("expires_at", new Date().toISOString()).select())?.[0] as Row | undefined;
  if (!i) throw new Fail("Este convite já foi usado ou venceu. Peça outro.", 403);
  let id: string | undefined;
  try {
    // endereço interno e senha aleatória que ninguém conhece: só se entra por código
    const { data, error } = await admin.auth.admin.createUser({ email: `${i.username}@casa.example`, password: hex(32), email_confirm: true });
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
  const code = String(b.code ?? "").replace(/\D/g, "");
  const row = must(await admin.rpc("take_code", { p_email: email, p_hash: await sha(email + ":" + code) }))?.[0] as Row | undefined;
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
  return { id, access_token: s.session.access_token, refresh_token: s.session.refresh_token };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Método inválido." }, 405);
  try {
    const b = await req.json().catch(() => ({})) as Row;
    if (b.action === "invite") { const i = await byLink(b.invite); return reply({ name: i.name, email: i.email ? mask(i.email) : null }); }
    if (b.action === "send") return reply(await send(b));
    if (b.action === "verify") return reply(await verify(b));
    throw new Fail("Pedido inválido.");
  } catch (e) {
    if (e instanceof Fail) return reply({ error: e.message }, e.status);
    console.error(e);
    return reply({ error: "Algo falhou. Tente de novo." }, 500);
  }
});
