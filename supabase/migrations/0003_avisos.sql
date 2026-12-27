-- Avisos no celular (web push). O banco percebe a novidade e chama a função "avisos", que envia.
create extension if not exists pg_net;

-- chaves geradas no próprio servidor; nenhum perfil do aplicativo lê esta tabela
create table public.push_config (
  id int primary key default 1 check (id = 1),
  hook_secret text not null default gen_random_uuid()::text || gen_random_uuid()::text,
  vapid jsonb
);
alter table public.push_config enable row level security;
insert into public.push_config (id) values (1);

-- um registro por aparelho; o endereço precisa ser de um serviço de push conhecido
create table public.push_subs (
  endpoint text primary key check (length(endpoint) <= 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com)/'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  user_id uuid not null references public.members(user_id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.push_subs (user_id);
alter table public.push_subs enable row level security;
revoke all on public.push_config, public.push_subs from anon, authenticated;
grant all on public.push_config, public.push_subs to service_role;

-- se outra pessoa entrar no mesmo aparelho, ele passa a ser dela
create function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_member() then raise exception 'sem permissão' using errcode = '42501'; end if;
  insert into public.push_subs (endpoint, p256dh, auth, user_id) values (p_endpoint, p_p256dh, p_auth, auth.uid())
    on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_id = excluded.user_id;
end $$;
create function public.drop_push(p_endpoint text) returns void language sql security definer set search_path = '' as
$$ delete from public.push_subs where endpoint = p_endpoint and user_id = auth.uid() $$;
revoke all on function public.save_push(text, text, text), public.drop_push(text) from public, anon;
grant execute on function public.save_push(text, text, text), public.drop_push(text) to authenticated;

-- uma chamada por gravação, mesmo com vários itens; falha no aviso nunca impede salvar
create function private.notify_push() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_rows jsonb;
begin
  if tg_table_name = 'notes' then
    select jsonb_agg(jsonb_build_object('kind', kind, 'text', left(text, 120)) order by at) into v_rows from changed where kind in ('buy', 'fix');
  else
    select jsonb_agg(to_jsonb(c)) into v_rows from changed c;
  end if;
  if v_rows is null then return null; end if;
  perform net.http_post(
    url := 'https://ckpbuxnlfwishzwhyidk.supabase.co/functions/v1/avisos',
    body := jsonb_build_object('table', tg_table_name, 'op', tg_op, 'actor', auth.uid(), 'rows', v_rows),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-casa-secret', (select hook_secret from public.push_config)),
    timeout_milliseconds := 15000);
  return null;
exception when others then
  raise warning 'aviso não enviado: %', sqlerrm;
  return null;
end $$;
revoke all on function private.notify_push() from public, anon, authenticated;
create trigger push_new after insert on public.reservations referencing new table as changed for each statement execute function private.notify_push();
create trigger push_del after delete on public.reservations referencing old table as changed for each statement execute function private.notify_push();
create trigger push_new after insert on public.expenses referencing new table as changed for each statement execute function private.notify_push();
create trigger push_new after insert on public.notes referencing new table as changed for each statement execute function private.notify_push();
