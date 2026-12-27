// Convites e acessos. Só para quem administra; cada chamada confere aqui dentro quem está pedindo.
// A entrada por código fica na função "entrar".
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
const text = (v: unknown, max: number) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
const sha = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((x) => x.toString(16).padStart(2, "0")).join("");

function email(v: unknown) {
  const e = text(v, 200).toLowerCase();
  if (!e) return null;
  if (e.length > 120 || !/^[a-z0-9._%+'-]+@([a-z0-9-]+\.)+[a-z0-9-]{2,}$/.test(e)) throw new Fail("Confira o e-mail.");
  return e;
}
const taken = (e: { code?: string } | null) => e?.code === "23505" ? new Fail("Esse e-mail já é de outra pessoa.") : new Fail("Não consegui salvar.", 500);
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

// Um convite por pessoa: gerar outro cancela o anterior. O código só aparece aqui; no banco fica o hash.
async function newInvite(b: Record<string, unknown>) {
  const r = role(b.role), n = name(b.name), mail = email(b.email);
  // identificador interno: o do convite que está sendo refeito, ou um novo a partir do nome
  const username = typeof b.username === "string" && /^[a-z0-9._-]{3,30}$/.test(b.username) ? b.username
    : (n.normalize("NFD").replace(/[^A-Za-z0-9]/g, "").toLowerCase().slice(0, 20) || "pessoa") + "-" + hex(3);
  const { data: dup } = await admin.from("members").select("user_id").eq("username", username).maybeSingle();
  if (dup) throw new Fail("Essa pessoa já entrou.");
  if (mail) {
    await admin.from("invites").delete().eq("email", mail).lt("expires_at", new Date().toISOString()).neq("username", username);
    const { data: c } = await admin.from("contacts").select("user_id").eq("email", mail).maybeSingle();
    if (c) throw new Fail("Esse e-mail já é de outra pessoa.");
  }
  const code = hex(16).replace(/(.{4})(?=.)/g, "$1-");
  const { error } = await admin.from("invites").upsert({
    username, name: n, role: r, partner_id: partner(b.partner_id, r), email: mail, code_hash: await sha(code), expires_at: new Date(Date.now() + 30 * 864e5).toISOString(),
  }, { onConflict: "username" });
  if (error) { console.error("newInvite", error.message); throw taken(error); }
  await admin.from("login_codes").delete().eq("invite", username);
  return { code };
}
async function listInvites() {
  const { data, error } = await admin.from("invites").select("username, name, role, partner_id, email, expires_at").order("name");
  if (error) throw new Fail("Não consegui ler os convites.", 500);
  return { invites: data };
}
async function cancelInvite(b: Record<string, unknown>) {
  const { error } = await admin.from("invites").delete().eq("username", text(b.username, 30));
  if (error) throw new Fail("Não consegui cancelar o convite.", 500);
}

// whoami roda com o login da pessoa: confere bloqueio, saída e o prazo de 90 dias
async function requireAdmin(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (jwt.split(".").length !== 3) throw new Fail("Entre de novo.", 401);
  const { data, error } = await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${jwt}` } },
  }).rpc("whoami");
  if (error || !data) throw new Fail("Entre de novo.", 401);
  if (data.role !== "admin") throw new Fail("Só quem administra pode mudar acessos.", 403);
  return data.id as string;
}

// o banco grava tudo de uma vez e explica o que recusou
async function rpc(f: string, args: Record<string, unknown>) {
  const { error } = await admin.rpc(f, args);
  if (error?.code === "P0001") throw new Fail(error.message);
  if (error) { console.error(f, error.message); throw error.code === "23505" ? taken(error) : new Fail("Não consegui salvar.", 500); }
}
const uid = (v: unknown) => { const id = text(v, 40); if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new Fail("Acesso inválido."); return id; };
async function update(b: Record<string, unknown>, me: string) {
  const id = uid(b.user_id), r = id === me ? "admin" : role(b.role);
  await rpc("save_member", { p_me: me, p_id: id, p_name: name(b.name), p_role: r, p_active: b.active !== false, p_partner: partner(b.partner_id, r), p_email: email(b.email) });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Método inválido." }, 405);
  try {
    const me = await requireAdmin(req);
    const raw = await req.text();
    if (raw.length > 5000) throw new Fail("Pedido inválido.", 413);
    let b: Record<string, unknown> = {};
    try { b = Object(JSON.parse(raw)); } catch { /* pedido inválido abaixo */ }
    if (b.action === "invite_new") return reply(await newInvite(b));
    if (b.action === "invite_list") return reply(await listInvites());
    if (b.action === "invite_cancel") await cancelInvite(b);
    else if (b.action === "update") await update(b, me);
    else if (b.action === "disconnect") await rpc("drop_devices", { p_id: uid(b.user_id) });
    else throw new Fail("Pedido inválido.");
    return reply({ ok: true });
  } catch (e) {
    if (e instanceof Fail) return reply({ error: e.message }, e.status);
    console.error(e);
    return reply({ error: "Algo falhou. Tente de novo." }, 500);
  }
});
