-- Casa de praia: estrutura e regras de acesso.
-- Papéis: admin (sócio que gerencia acessos), socio, zelador (só calendário e notas de comprar/arrumar).
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create table public.partners (
  id text primary key check (id ~ '^[a-l]$'),
  name text not null check (length(btrim(name)) between 1 and 24),
  off boolean not null default false,
  pos int not null default 0
);
create table public.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9._-]{3,30}$'),
  name text not null check (length(btrim(name)) between 1 and 40),
  role text not null check (role in ('admin','socio','zelador')),
  partner_id text references public.partners(id),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.house (
  id int primary key default 1 check (id = 1),
  name text not null default 'Casa de praia' check (length(btrim(name)) between 1 and 40)
);
create table public.rule (
  id int primary key default 1 check (id = 1),
  mode text not null default 'equal' check (mode in ('equal','pct')),
  pct jsonb not null default '{}'
);
-- código de uso único para criar o primeiro acesso; só a função do servidor lê
create table public.setup (code_hash text primary key);

create function private.my_role() returns text language sql stable security definer set search_path = '' as
$$ select role from public.members where user_id = (select auth.uid()) and active $$;
create function private.is_socio() returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce(private.my_role() in ('admin','socio'), false) $$;
create function private.is_member() returns boolean language sql stable security definer set search_path = '' as
$$ select private.my_role() is not null $$;
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated, service_role;

-- as partes da despesa precisam somar exatamente o total, em centavos
create function public.split_ok(s jsonb, total bigint) returns boolean language sql immutable set search_path = '' as
$$ select jsonb_typeof(s) = 'object' and coalesce((select bool_and(k ~ '^[a-l]$' and jsonb_typeof(v) = 'number' and (v #>> '{}') ~ '^[0-9]+$') from jsonb_each(s) x(k, v)), false)
   and (select sum(case when (v #>> '{}') ~ '^[0-9]+$' then (v #>> '{}')::bigint end) from jsonb_each(s) x(k, v)) = total $$;

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  who text not null references public.partners(id),
  "from" date not null, "to" date not null, note text not null default '' check (length(note) <= 120),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check ("to" > "from")
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  cents bigint not null check (cents > 0 and cents < 100000000000),
  "desc" text not null check (length(btrim("desc")) between 1 and 80),
  date date not null, cat text not null default 'Outros' check (length(cat) <= 40),
  paid text not null references public.partners(id),
  mode text not null check (mode in ('rule','some','vals')),
  split jsonb not null, w jsonb not null default '{}', receipt text not null default '',
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint split_soma check (public.split_ok(split, cents))
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  "from" text not null references public.partners(id), "to" text not null references public.partners(id),
  cents bigint not null check (cents > 0 and cents < 100000000000), date date not null,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check ("from" <> "to")
);
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('buy','fix','etc')),
  text text not null check (length(btrim(text)) between 1 and 2000),
  done boolean not null default false, at bigint not null default 0,
  photos text[] not null default '{}' check (cardinality(photos) <= 6),
  author text not null default '',
  created_by uuid default auth.uid() references auth.users(id) on delete set null
);

-- autoria vem do login, nunca do que o navegador envia
create function private.stamp_note() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then new.author := old.author; new.created_by := old.created_by;
  elsif auth.uid() is not null then
    new.created_by := auth.uid();
    new.author := coalesce((select name from public.members where user_id = auth.uid()), '');
  end if;
  return new;
end $$;
create trigger stamp_note before insert or update on public.notes for each row execute function private.stamp_note();
create function private.stamp_row() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then new.created_by := old.created_by; new.created_at := old.created_at;
  elsif auth.uid() is not null then new.created_by := auth.uid(); end if;
  return new;
end $$;
create trigger stamp_row before insert or update on public.reservations for each row execute function private.stamp_row();
create trigger stamp_row before insert or update on public.expenses for each row execute function private.stamp_row();
create trigger stamp_row before insert or update on public.payments for each row execute function private.stamp_row();
revoke all on function private.stamp_note(), private.stamp_row() from public, anon, authenticated;

alter table public.partners enable row level security;
alter table public.members enable row level security;
alter table public.house enable row level security;
alter table public.rule enable row level security;
alter table public.setup enable row level security;
alter table public.reservations enable row level security;
alter table public.expenses enable row level security;
alter table public.payments enable row level security;
alter table public.notes enable row level security;

revoke all on all tables in schema public from anon, authenticated;
grant all on all tables in schema public to service_role;
grant select on public.members to authenticated;
grant select, insert, update, delete on public.partners, public.house, public.rule, public.reservations, public.expenses, public.payments, public.notes to authenticated;

create policy ver on public.members for select to authenticated using (user_id = (select auth.uid()) or (select private.is_socio()));
create policy ver on public.partners for select to authenticated using ((select private.is_member()));
create policy inc on public.partners for insert to authenticated with check ((select private.is_socio()));
create policy alt on public.partners for update to authenticated using ((select private.is_socio())) with check ((select private.is_socio()));
create policy exc on public.partners for delete to authenticated using ((select private.is_socio()));
create policy ver on public.house for select to authenticated using ((select private.is_member()));
create policy alt on public.house for update to authenticated using ((select private.is_socio())) with check ((select private.is_socio()));
create policy tudo on public.rule for all to authenticated using ((select private.is_socio())) with check ((select private.is_socio()));
create policy ver on public.reservations for select to authenticated using ((select private.is_member()));
create policy inc on public.reservations for insert to authenticated with check ((select private.is_socio()));
create policy alt on public.reservations for update to authenticated using ((select private.is_socio())) with check ((select private.is_socio()));
create policy exc on public.reservations for delete to authenticated using ((select private.is_socio()));
create policy tudo on public.expenses for all to authenticated using ((select private.is_socio())) with check ((select private.is_socio()));
create policy tudo on public.payments for all to authenticated using ((select private.is_socio())) with check ((select private.is_socio()));
create policy ver on public.notes for select to authenticated using ((select private.is_socio()) or ((select private.is_member()) and kind in ('buy','fix')));
create policy inc on public.notes for insert to authenticated with check ((select private.is_socio()) or ((select private.is_member()) and kind in ('buy','fix')));
create policy alt on public.notes for update to authenticated using ((select private.is_socio()) or ((select private.is_member()) and kind in ('buy','fix')))
  with check ((select private.is_socio()) or ((select private.is_member()) and kind in ('buy','fix')));
-- o zelador só exclui o que ele mesmo anotou
create policy exc on public.notes for delete to authenticated using ((select private.is_socio()) or ((select private.is_member()) and kind in ('buy','fix') and created_by = (select auth.uid())));

-- grava casa, regra e sócios de uma vez só; roda com as permissões de quem chama
create function public.save_house(p_house text, p_mode text, p_pct jsonb, p_people jsonb) returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not private.is_socio() then raise exception 'sem permissão' using errcode = '42501'; end if;
  if (select count(*) from jsonb_array_elements(p_people) p where not coalesce((p->>'off')::boolean, false)) < 2 then raise exception 'mínimo de dois sócios' using errcode = '22023'; end if;
  update public.house set name = btrim(p_house) where id = 1;
  update public.rule set mode = p_mode, pct = p_pct where id = 1;
  delete from public.partners where id not in (select p->>'id' from jsonb_array_elements(p_people) p);
  insert into public.partners (id, name, off, pos)
    select p->>'id', btrim(p->>'name'), coalesce((p->>'off')::boolean, false), n::int from jsonb_array_elements(p_people) with ordinality x(p, n)
    on conflict (id) do update set name = excluded.name, off = excluded.off, pos = excluded.pos;
end $$;
revoke all on function public.save_house(text, text, jsonb, jsonb), public.split_ok(jsonb, bigint) from public, anon;
grant execute on function public.save_house(text, text, jsonb, jsonb), public.split_ok(jsonb, bigint) to authenticated, service_role;

insert into public.house (id) values (1);
insert into public.rule (id) values (1);

-- fotos: recibos só para sócios; fotos das notas seguem o acesso à nota
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('recibos', 'recibos', false, 5242880, array['image/jpeg']),
  ('notas', 'notas', false, 5242880, array['image/jpeg']);
create policy recibos_ver on storage.objects for select to authenticated using (bucket_id = 'recibos' and (select private.is_socio()));
create policy recibos_inc on storage.objects for insert to authenticated with check (bucket_id = 'recibos' and (select private.is_socio()));
create policy notas_ver on storage.objects for select to authenticated using (bucket_id = 'notas' and (select private.is_member())
  and ((select private.is_socio()) or owner_id = (select auth.uid())::text or exists (select 1 from public.notes n where storage.objects.name = any (n.photos))));
create policy notas_inc on storage.objects for insert to authenticated with check (bucket_id = 'notas' and (select private.is_member()));

alter publication supabase_realtime add table public.partners, public.house, public.rule, public.reservations, public.expenses, public.payments, public.notes;
