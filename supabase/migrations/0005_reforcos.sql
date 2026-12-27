-- Reforços depois da revisão: entradas registradas, pedidos de código independentes, acessos numa só transação e limites.

-- só vale a sessão aberta pela função "entrar"; derrubar um aparelho é apagar o registro
create table public.logins (
  session_id uuid primary key,
  user_id uuid not null references public.members(user_id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.logins (user_id);
alter table public.logins enable row level security;
revoke all on public.logins from anon, authenticated;
grant all on public.logins to service_role;
insert into public.logins (session_id, user_id, created_at)
  select s.id, s.user_id, s.created_at from auth.sessions s join public.members m on m.user_id = s.user_id
  where s.created_at > coalesce(m.sessions_after, '-infinity');
create or replace function private.session_until() returns timestamptz language sql stable security definer set search_path = '' as
$$ select l.created_at + interval '90 days' from public.logins l join auth.sessions s on s.id = l.session_id and s.user_id = l.user_id
   where l.session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid and l.user_id = (select auth.uid()) $$;
alter table public.members drop column sessions_after;

-- cada pedido de código tem o próprio número: errar ou pedir demais não derruba o pedido de outra pessoa
drop function public.new_code(text, text, uuid, text);
drop function public.take_code(text, text);
drop table public.login_codes;
create table public.login_codes (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  ip text not null,
  code_hash text not null,
  user_id uuid references public.members(user_id) on delete cascade,
  invite text references public.invites(username) on update cascade on delete cascade,
  attempts int not null default 0,
  sent_at timestamptz not null default now()
);
create index on public.login_codes (email, sent_at);
create index on public.login_codes (ip, sent_at);
alter table public.login_codes enable row level security;
revoke all on public.login_codes from anon, authenticated;
grant all on public.login_codes to service_role;
create function public.new_code(p_email text, p_hash text, p_user uuid, p_invite text, p_ip text) returns uuid language plpgsql security invoker set search_path = '' as $$
declare v uuid;
begin
  perform pg_advisory_xact_lock(8105, 1);
  delete from public.login_codes where sent_at < now() - interval '1 day';
  if exists (select 1 from public.login_codes where email = p_email and ip = p_ip and sent_at > now() - interval '45 seconds')
    or (select count(*) from public.login_codes where email = p_email and ip = p_ip) >= 10
    or (select count(*) from public.login_codes where ip = p_ip and sent_at > now() - interval '1 hour') >= 20
    or (select count(*) from public.login_codes where email = p_email and sent_at > now() - interval '1 hour') >= 15
    or (select count(*) from public.login_codes where email = p_email) >= 40
    or (p_invite is not null and (select count(*) from public.login_codes where invite = p_invite) >= 10)
  then return null; end if;
  insert into public.login_codes (email, ip, code_hash, user_id, invite) values (p_email, p_ip, p_hash, p_user, p_invite) returning id into v;
  return v;
end $$;
create function public.take_code(p_id uuid, p_email text, p_hash text) returns table (user_id uuid, invite text) language plpgsql security invoker set search_path = '' as $$
declare c public.login_codes;
begin
  update public.login_codes l set attempts = l.attempts + 1
    where l.id = p_id and l.email = p_email and l.attempts < 5 and l.sent_at > now() - interval '10 minutes' returning l.* into c;
  if not found or c.code_hash <> p_hash then return; end if;
  update public.login_codes l set attempts = 5 where l.id = p_id;
  return query select c.user_id, c.invite;
end $$;
revoke all on function public.new_code(text, text, uuid, text, text), public.take_code(uuid, text, text) from public, anon, authenticated;
grant execute on function public.new_code(text, text, uuid, text, text), public.take_code(uuid, text, text) to service_role;

-- edição de acesso: ou grava tudo, ou nada. Quem pede precisa continuar administrador, então sempre sobra um.
create function public.save_member(p_me uuid, p_id uuid, p_name text, p_role text, p_active boolean, p_partner text, p_email text) returns void language plpgsql security invoker set search_path = '' as $$
declare v_old text; v_mail boolean;
begin
  perform pg_advisory_xact_lock(8105, 2);
  if not exists (select 1 from public.members where user_id = p_me and active and role = 'admin') then raise exception 'Só quem administra pode mudar acessos.'; end if;
  if not exists (select 1 from public.members where user_id = p_id) then raise exception 'Acesso não encontrado.'; end if;
  if p_partner is not null and not exists (select 1 from public.partners where id = p_partner) then raise exception 'Esse sócio não existe mais. Atualize a página.'; end if;
  if p_me = p_id then p_role := 'admin'; p_active := true; end if;
  select email into v_old from public.contacts where user_id = p_id;
  v_mail := p_email is distinct from v_old;
  if v_mail then
    if p_email is null then raise exception 'Informe o e-mail. Sem ele, a pessoa não consegue entrar de novo.'; end if;
    if p_me = p_id then raise exception 'Para trocar o seu próprio e-mail, peça a outro administrador.'; end if;
    delete from public.invites where email = p_email and expires_at < now();
    if exists (select 1 from public.contacts where email = p_email) or exists (select 1 from public.invites where email = p_email) then raise exception 'Esse e-mail já é de outra pessoa.'; end if;
    insert into public.contacts (user_id, email) values (p_id, p_email) on conflict (user_id) do update set email = excluded.email;
  end if;
  update public.members set name = p_name, role = p_role, active = p_active, partner_id = p_partner where user_id = p_id;
  if v_mail or not p_active then perform public.drop_devices(p_id); end if;
end $$;
create function public.drop_devices(p_id uuid) returns void language sql security invoker set search_path = '' as $$
  delete from public.logins where user_id = p_id;
  delete from public.push_subs where user_id = p_id;
  delete from public.login_codes where user_id = p_id;
$$;
revoke all on function public.save_member(uuid, uuid, text, text, boolean, text, text), public.drop_devices(uuid) from public, anon, authenticated;
grant execute on function public.save_member(uuid, uuid, text, text, boolean, text, text), public.drop_devices(uuid) to service_role;

-- nota de outra pessoa: o zelador marca como resolvida e acrescenta fotos dele, mas não reescreve
create or replace function private.stamp_note() returns trigger language plpgsql security definer set search_path = '' as $$
declare z boolean := auth.uid() is not null and not private.is_socio(); had text[] := '{}';
begin
  if tg_op = 'UPDATE' then
    new.author := old.author; new.created_by := old.created_by; had := old.photos;
    if z and old.created_by is distinct from auth.uid() then
      new.text := old.text; new.kind := old.kind; new.at := old.at;
      if not old.photos <@ new.photos then new.photos := old.photos; end if;
    end if;
  elsif auth.uid() is not null then
    new.created_by := auth.uid();
    new.author := coalesce((select name from public.members where user_id = auth.uid()), '');
  end if;
  if z and exists (select 1 from unnest(new.photos) p where p <> all (had)
    and not exists (select 1 from storage.objects o where o.bucket_id = 'notas' and o.name = p and o.owner_id = auth.uid()::text)) then
    raise exception 'foto de outra pessoa' using errcode = '42501';
  end if;
  return new;
end $$;

-- parte de despesa só para sócio que existe, e sócio com parte em despesa não some
create function private.check_split() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from jsonb_each_text(new.split) s where s.value::bigint > 0 and not exists (select 1 from public.partners p where p.id = s.key)) then
    raise exception 'sócio inexistente' using errcode = '23503'; end if;
  return new;
end $$;
create trigger valida_split after insert or update on public.expenses for each row execute function private.check_split();
create function private.keep_partner() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.expenses e where coalesce((e.split ->> old.id)::bigint, 0) > 0) then raise exception 'sócio em uso' using errcode = '23503'; end if;
  return old;
end $$;
create trigger mantem_socio before delete on public.partners for each row execute function private.keep_partner();
revoke all on function private.check_split(), private.keep_partner() from public, anon, authenticated;

-- p_known: sócios que a tela mostrava ao abrir; se alguém mudou a lista nesse meio tempo, não grava por cima
drop function public.save_house(text, text, jsonb, jsonb);
create function public.save_house(p_house text, p_mode text, p_pct jsonb, p_people jsonb, p_known text[] default null) returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_socio() then raise exception 'sem permissão' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(8105, 3);
  if p_known is not null and (select array_agg(id order by id) from public.partners) is distinct from (select array_agg(x order by x) from unnest(p_known) x) then
    raise exception 'lista mudou' using errcode = 'CASA1'; end if;
  if (select count(*) from jsonb_array_elements(p_people) p where not coalesce((p->>'off')::boolean, false)) < 2 then raise exception 'mínimo de dois sócios' using errcode = '22023'; end if;
  update public.house set name = btrim(p_house) where id = 1;
  update public.rule set mode = p_mode, pct = p_pct where id = 1;
  delete from public.partners where id not in (select p->>'id' from jsonb_array_elements(p_people) p);
  insert into public.partners (id, name, off, pos)
    select p->>'id', btrim(p->>'name'), coalesce((p->>'off')::boolean, false), n::int from jsonb_array_elements(p_people) with ordinality x(p, n)
    on conflict (id) do update set name = excluded.name, off = excluded.off, pos = excluded.pos;
end $$;
revoke all on function public.save_house(text, text, jsonb, jsonb, text[]) from public, anon;
grant execute on function public.save_house(text, text, jsonb, jsonb, text[]) to authenticated, service_role;
revoke insert, delete on public.rule, public.house from authenticated;

alter table public.reservations add check ("from" >= '2000-01-01' and "to" <= '2100-01-01');
alter table public.expenses add check (date between '2000-01-01' and '2100-01-01'), add check (length(receipt) <= 60 and length(w::text) <= 600 and length(split::text) <= 600);
alter table public.payments add check (date between '2000-01-01' and '2100-01-01');
alter table public.notes add check (length(array_to_string(photos, ',')) <= 400);

alter table public.push_subs drop constraint push_subs_endpoint_check;
alter table public.push_subs add constraint push_subs_endpoint_check check (length(endpoint) <= 1000 and endpoint ~
  '^https://(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com)/');
