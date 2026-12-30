-- Reembolso: gasto que o zelador pagou do próprio bolso. Ele lança e acompanha; um sócio marca como pago e o valor vira despesa.
alter table public.notes drop constraint notes_kind_check;
alter table public.notes add constraint notes_kind_check check (kind in ('buy', 'fix', 'rmb', 'etc'));
alter table public.notes
  add column cents bigint, add column date date,
  add column expense uuid unique references public.expenses(id) on delete set null,
  add column paid_by text references public.partners(id), add column paid_at timestamptz,
  add constraint notes_reembolso check (case when kind = 'rmb'
    then cents is not null and cents > 0 and cents < 100000000000 and date is not null and date between '2000-01-01' and '2100-01-01'
    else cents is null and date is null and expense is null end);
-- quem pagou e a despesa ligada só mudam pela função refund_notes, abaixo
revoke insert, update on public.notes from authenticated;
grant insert (id, kind, text, done, at, photos, cents, date), update (id, kind, text, done, at, photos, cents, date) on public.notes to authenticated;
alter policy ver on public.notes using ((select private.is_socio()) or ((select private.is_member()) and kind in ('buy', 'fix', 'rmb')));
alter policy inc on public.notes with check ((select private.is_socio()) or ((select private.is_member()) and kind in ('buy', 'fix', 'rmb')));
alter policy alt on public.notes using ((select private.is_socio()) or ((select private.is_member()) and kind in ('buy', 'fix', 'rmb')))
  with check ((select private.is_socio()) or ((select private.is_member()) and kind in ('buy', 'fix', 'rmb')));
alter policy exc on public.notes using ((select private.is_socio()) or ((select private.is_member()) and kind in ('buy', 'fix', 'rmb') and created_by = (select auth.uid())));

create or replace function private.stamp_note() returns trigger language plpgsql security definer set search_path = '' as $$
declare z boolean := auth.uid() is not null and not private.is_socio(); had text[] := '{}';
begin
  if tg_op = 'UPDATE' then
    new.author := old.author; new.created_by := old.created_by; had := old.photos;
    if z and old.created_by is distinct from auth.uid() then
      new.text := old.text; new.kind := old.kind; new.at := old.at; new.cents := old.cents; new.date := old.date;
      if not old.photos <@ new.photos then new.photos := old.photos; end if;
    end if;
    -- nota já reembolsada não muda; antes, é preciso desfazer o reembolso
    if old.expense is not null and (new.text, new.kind, new.cents, new.date, new.photos) is distinct from (old.text, old.kind, old.cents, old.date, old.photos) then
      raise exception 'nota já reembolsada' using errcode = 'CASA2'; end if;
  elsif auth.uid() is not null then
    new.created_by := auth.uid();
    new.author := coalesce((select name from public.members where user_id = auth.uid()), '');
  end if;
  if new.kind = 'rmb' then new.done := new.expense is not null; end if;
  if new.expense is null then new.paid_by := null; new.paid_at := null; end if;
  if z and exists (select 1 from unnest(new.photos) p where p <> all (had)
    and not exists (select 1 from storage.objects o where o.bucket_id = 'notas' and o.name = p and o.owner_id = auth.uid()::text)) then
    raise exception 'foto de outra pessoa' using errcode = '42501';
  end if;
  return new;
end $$;
create function private.keep_refund() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'notes' then
    if old.expense is not null then raise exception 'nota já reembolsada' using errcode = 'CASA2'; end if;
    return old;
  end if;
  if (new.cents, new."desc", new.date, new.cat, new.paid, new.mode, new.split, new.w, new.receipt) is distinct from (old.cents, old."desc", old.date, old.cat, old.paid, old.mode, old.split, old.w, old.receipt)
    and exists (select 1 from public.notes n where n.expense = old.id) then raise exception 'despesa de reembolso' using errcode = 'CASA2'; end if;
  return new;
end $$;
revoke all on function private.keep_refund() from public, anon, authenticated;
create trigger mantem_reembolso before delete on public.notes for each row execute function private.keep_refund();
create trigger mantem_reembolso before update on public.expenses for each row execute function private.keep_refund();

-- marca as notas como reembolsadas e cria uma despesa para cada uma, tudo ou nada; a mesma nota não entra duas vezes
create function public.refund_notes(p_paid text, p_w jsonb, p_items jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare v jsonb; n int; k int := jsonb_array_length(p_items);
begin
  if not private.is_socio() then raise exception 'sem permissão' using errcode = '42501'; end if;
  if k not between 1 and 100 then raise exception 'escolha as notas' using errcode = '22023'; end if;
  if not exists (select 1 from public.partners where id = p_paid and not off) then raise exception 'sócio inexistente' using errcode = '23503'; end if;
  perform 1 from public.notes where id in (select (i->>'id')::uuid from jsonb_array_elements(p_items) i) order by id for update;
  select jsonb_agg(i || jsonb_build_object('e', gen_random_uuid())), count(distinct t.id) into v, n
    from jsonb_array_elements(p_items) i join public.notes t on t.id = (i->>'id')::uuid and t.kind = 'rmb' and t.expense is null and t.cents = (i->>'cents')::bigint;
  if n <> k then raise exception 'as notas mudaram' using errcode = 'CASA3'; end if;
  insert into public.expenses (id, cents, "desc", date, cat, paid, mode, split, w)
    select (i->>'e')::uuid, t.cents, left(btrim(regexp_replace(t.text, '\s+', ' ', 'g')), 80), t.date, 'Reembolso ao zelador', p_paid, 'rule', i->'split', p_w
    from jsonb_array_elements(v) i join public.notes t on t.id = (i->>'id')::uuid;
  update public.notes t set expense = (i->>'e')::uuid, paid_by = p_paid, paid_at = now() from jsonb_array_elements(v) i where t.id = (i->>'id')::uuid;
end $$;
revoke all on function public.refund_notes(text, jsonb, jsonb) from public, anon;
grant execute on function public.refund_notes(text, jsonb, jsonb) to authenticated;

-- reembolso novo também avisa (a função "avisos" manda só para os sócios)
create or replace function private.notify_push() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_rows jsonb;
begin
  if tg_table_name = 'notes' then
    select jsonb_agg(jsonb_build_object('kind', kind, 'text', left(text, 120), 'cents', cents, 'author', author) order by at) into v_rows from changed where kind in ('buy', 'fix', 'rmb');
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
