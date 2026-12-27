-- Entrada por código enviado ao e-mail, sem senha. Cada aparelho fica conectado por 90 dias a partir da entrada.
-- e-mail real de cada pessoa: só ela e quem administra leem; só a função do servidor grava
create table public.contacts (
  user_id uuid primary key references public.members(user_id) on delete cascade,
  email text not null unique check (email = lower(email) and length(email) <= 120 and email ~ '^[^@\s<>,;:"]+@[^@\s<>,;:"]+\.[^@\s<>,;:"]+$')
);
alter table public.contacts enable row level security;
revoke all on public.contacts from anon, authenticated;
grant select on public.contacts to authenticated;
grant all on public.contacts to service_role;
alter table public.invites add column email text unique check (email = lower(email) and length(email) <= 120 and email ~ '^[^@\s<>,;:"]+@[^@\s<>,;:"]+\.[^@\s<>,;:"]+$');

-- aparelhos que entraram antes desta hora são desconectados
alter table public.members add column sessions_after timestamptz;

create function private.session_until() returns timestamptz language sql stable security definer set search_path = '' as
$$ select s.created_at + interval '90 days' from auth.sessions s join public.members m on m.user_id = s.user_id
   where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid and s.user_id = (select auth.uid()) and s.created_at > coalesce(m.sessions_after, '-infinity') $$;
create or replace function private.my_role() returns text language sql stable security definer set search_path = '' as
$$ select role from public.members where user_id = (select auth.uid()) and active and private.session_until() > now() $$;
revoke all on function private.session_until() from public, anon;
grant execute on function private.session_until() to authenticated, service_role;
create policy ver on public.contacts for select to authenticated using ((select private.is_member()) and (user_id = (select auth.uid()) or (select private.my_role()) = 'admin'));

-- quem sou eu neste aparelho; vazio se a entrada venceu ou foi encerrada
create function public.whoami() returns jsonb language sql stable security definer set search_path = '' as
$$ select jsonb_build_object('id', auth.uid(), 'role', private.my_role(), 'until', private.session_until()) where private.my_role() is not null $$;
revoke all on function public.whoami() from public, anon;
grant execute on function public.whoami() to authenticated;

-- códigos: um por e-mail, 10 minutos, 5 tentativas; no máximo 6 envios por hora e um a cada 45 segundos
create table public.login_codes (
  email text primary key,
  code_hash text not null,
  user_id uuid references public.members(user_id) on delete cascade,
  invite text references public.invites(username) on update cascade on delete cascade,
  attempts int not null default 0,
  sent_at timestamptz not null default now(),
  window_at timestamptz not null default now(),
  sends int not null default 1
);
alter table public.login_codes enable row level security;
revoke all on public.login_codes from anon, authenticated;
grant all on public.login_codes to service_role;
create function public.new_code(p_email text, p_hash text, p_user uuid, p_invite text) returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.login_codes as c (email, code_hash, user_id, invite) values (p_email, p_hash, p_user, p_invite)
  on conflict (email) do update set code_hash = excluded.code_hash, user_id = excluded.user_id, invite = excluded.invite, attempts = 0, sent_at = now(),
    sends = case when c.window_at < now() - interval '1 hour' then 1 else c.sends + 1 end,
    window_at = case when c.window_at < now() - interval '1 hour' then now() else c.window_at end
  where c.sent_at < now() - interval '45 seconds' and (c.sends < 6 or c.window_at < now() - interval '1 hour');
  return found;
end $$;
-- cada tentativa conta antes de comparar; o código certo só serve uma vez
create function public.take_code(p_email text, p_hash text) returns table (user_id uuid, invite text) language plpgsql security invoker set search_path = '' as $$
declare c public.login_codes;
begin
  update public.login_codes l set attempts = l.attempts + 1
    where l.email = p_email and l.attempts < 5 and l.sent_at > now() - interval '10 minutes' returning l.* into c;
  if not found or c.code_hash <> p_hash then return; end if;
  update public.login_codes l set attempts = 5 where l.email = p_email;
  return query select c.user_id, c.invite;
end $$;
revoke all on function public.new_code(text, text, uuid, text), public.take_code(text, text) from public, anon, authenticated;
grant execute on function public.new_code(text, text, uuid, text), public.take_code(text, text) to service_role;

-- o aviso no celular dura o mesmo que a entrada no aparelho
alter table public.push_subs add column expires_at timestamptz not null default now() + interval '90 days';
create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'sem permissão' using errcode = '42501'; end if;
  insert into public.push_subs (endpoint, p256dh, auth, user_id, expires_at) values (p_endpoint, p_p256dh, p_auth, auth.uid(), private.session_until())
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_id = excluded.user_id, expires_at = excluded.expires_at;
end $$;
