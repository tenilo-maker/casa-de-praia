-- quem recebe o convite pode informar o próprio e-mail antes de instalar o aplicativo, e corrigir enquanto não entrou
alter table public.invites add column email_self boolean not null default false;

-- mudança de datas ou de pessoa em uma reserva também avisa; mudar só a observação, não
create function private.notify_change() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_rows jsonb;
begin
  select jsonb_agg(to_jsonb(n) || jsonb_build_object('old', jsonb_build_object('who', o.who, 'from', o."from", 'to', o."to"))) into v_rows
    from changed n join before o on o.id = n.id where (n.who, n."from", n."to") is distinct from (o.who, o."from", o."to");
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
revoke all on function private.notify_change() from public, anon, authenticated;
create trigger push_alt after update on public.reservations referencing old table as before new table as changed for each statement execute function private.notify_change();
