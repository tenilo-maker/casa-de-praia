// Cria e gerencia acessos. Cada chamada confere aqui dentro quem está pedindo.
import { createClient } from "npm:@supabase/supabase-js@2.110.0";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
class Fail extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const emailOf = (u: string) => `${u}@casa.example`;
const text = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
const sha = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

function login(v: unknown) {
  const u = text(v, 40).toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(u)) throw new Fail("O usuário precisa ter de 3 a 30 letras, números, ponto, hífen ou sublinhado, sem espaços nem acentos.");
  return u;
}
function password(v: unknown) {
  if (typeof v !== "string" || v.length < 8 || v.length > 72) throw new Fail("A senha precisa ter de 8 a 72 caracteres.");
  return v;
}
function name(v: unknown) {
  const n = text(v, 40);
  if (!n) throw new Fail("Informe o nome.");
  return n;
}
function role(v: unknown) {
  if (v !== "admin" && v !== "socio" && v !== "zelador") throw new Fail("Perfil inválido.");
  return v;
}
const partner = (v: unknown, r: string) => r !== "zelador" && typeof v === "string" && /^[a-l]$/.test(v) ? v : null;

async function create(b: Record<string, unknown>, r: string) {
  const username = login(b.username), pass = password(b.password), n = name(b.name);
  const { data: dup } = await admin.from("members").select("user_id").eq("username", username).maybeSingle();
  if (dup) throw new Fail("Esse usuário já existe.");
  const { data, error } = await admin.auth.admin.createUser({ email: emailOf(username), password: pass, email_confirm: true });
  if (error || !data.user) { console.error("createUser", error?.message); throw new Fail(error?.code === "weak_password" ? "Senha fraca. Escolha outra." : "Não consegui criar o acesso.", 500); }
  const { error: e2 } = await admin.from("members").insert({ user_id: data.user.id, username, name: n, role: r, partner_id: partner(b.partner_id, r) });
  if (e2) { console.error("members", e2.message); await admin.auth.admin.deleteUser(data.user.id); throw new Fail("Não consegui criar o acesso.", 500); }
}

async function setup(b: Record<string, unknown>) {
  // valida antes de gastar o código, que só serve uma vez
  login(b.username); password(b.password); name(b.name);
  const hash = await sha(text(b.code, 100));
  const { data, error } = await admin.from("setup").delete().eq("code_hash", hash).select();
  if (error) throw new Fail("Não consegui conferir o código.", 500);
  if (!data?.length) throw new Fail("Código inválido ou já usado.", 403);
  try { await create(b, "admin"); } catch (e) { await admin.from("setup").insert({ code_hash: hash }); throw e; }
  await closeSetup();
}

// Convite: a pessoa abre um link com código de uso único, ou entra com usuário e senha inicial, e escolhe a própria senha.
// Enquanto ela não escolhe, a conta não existe: a senha inicial não dá acesso a nenhum dado.
async function invite(b: Record<string, unknown>) {
  const hash = await sha(b.initial === undefined ? text(b.code, 100) : `inicial:${login(b.username)}:${text(b.initial, 72)}`);
  const { data: c, error } = await admin.from("invites").select("*").eq("code_hash", hash).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error) throw new Fail("Não consegui conferir o convite.", 500);
  if (!c) throw new Fail("Este convite já foi usado ou venceu. Peça outro a quem administra o aplicativo.", 403);
  if (b.password === undefined) return { name: c.name, username: c.username };
  password(b.password);
  const { data: used, error: e2 } = await admin.from("invites").delete().eq("code_hash", hash).select();
  if (e2) throw new Fail("Não consegui conferir o convite.", 500);
  if (!used.length) throw new Fail("Este convite já foi usado.", 403);
  try { await create({ ...c, password: b.password }, role(c.role)); } catch (e) { await admin.from("invites").insert(c); throw e; }
  if (c.role === "admin") await closeSetup();
  return { username: c.username };
}
// Depois que existe quem administra, o código de configuração deixa de valer.
async function closeSetup() {
  const { error } = await admin.from("setup").delete().neq("code_hash", "");
  if (error) console.error("closeSetup", error.message);
}
// Um convite por usuário: gerar outro cancela o anterior. O código só aparece aqui; no banco fica o hash.
async function newInvite(b: Record<string, unknown>) {
  const r = role(b.role), username = login(b.username), n = name(b.name);
  const { data: dup } = await admin.from("members").select("user_id").eq("username", username).maybeSingle();
  if (dup) throw new Fail("Esse usuário já existe.");
  const code = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("").replace(/(.{4})(?=.)/g, "$1-");
  const { error } = await admin.from("invites").upsert({
    username, name: n, role: r, partner_id: partner(b.partner_id, r), code_hash: await sha(code), expires_at: new Date(Date.now() + 30 * 864e5).toISOString(),
  }, { onConflict: "username" });
  if (error) { console.error("newInvite", error.message); throw new Fail("Não consegui criar o convite.", 500); }
  return { code };
}
async function listInvites() {
  const { data, error } = await admin.from("invites").select("username, name, role, partner_id, expires_at").order("name");
  if (error) throw new Fail("Não consegui ler os convites.", 500);
  return { invites: data };
}
async function cancelInvite(b: Record<string, unknown>) {
  const { error } = await admin.from("invites").delete().eq("username", login(b.username));
  if (error) throw new Fail("Não consegui cancelar o convite.", 500);
}

async function requireAdmin(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } };
  if (!data.user) throw new Fail("Entre de novo.", 401);
  const { data: m } = await admin.from("members").select("role, active").eq("user_id", data.user.id).maybeSingle();
  if (!m?.active || m.role !== "admin") throw new Fail("Só quem administra pode mudar acessos.", 403);
  return data.user.id;
}

async function update(b: Record<string, unknown>, me: string) {
  const id = text(b.user_id, 40), n = name(b.name);
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Fail("Acesso inválido.");
  const self = id === me, r = self ? "admin" : role(b.role), active = self || b.active !== false;
  const pass = b.password ? password(b.password) : null;
  const { data, error } = await admin.from("members").update({ name: n, role: r, active, partner_id: partner(b.partner_id, r) }).eq("user_id", id).select("user_id");
  if (error) throw new Fail("Não consegui salvar.", 500);
  if (!data.length) throw new Fail("Acesso não encontrado.", 404);
  if (pass) {
    const { error: e } = await admin.auth.admin.updateUserById(id, { password: pass });
    if (e) throw new Fail("Os dados foram salvos, mas não consegui trocar a senha.", 500);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Método inválido." }, 405);
  try {
    const b = await req.json().catch(() => ({})) as Record<string, unknown>;
    if (b.action === "setup") { await setup(b); return reply({ ok: true }); }
    if (b.action === "invite") return reply(await invite(b));
    const me = await requireAdmin(req);
    if (b.action === "invite_new") return reply(await newInvite(b));
    if (b.action === "invite_list") return reply(await listInvites());
    if (b.action === "invite_cancel") await cancelInvite(b);
    else if (b.action === "update") await update(b, me);
    else throw new Fail("Pedido inválido.");
    return reply({ ok: true });
  } catch (e) {
    if (e instanceof Fail) return reply({ error: e.message }, e.status);
    console.error(e);
    return reply({ error: "Algo falhou. Tente de novo." }, 500);
  }
});
