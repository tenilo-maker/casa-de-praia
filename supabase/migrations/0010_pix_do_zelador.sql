-- Chave Pix do zelador: os sócios veem para reembolsar; só quem administra cadastra ou troca. A chave nunca entra no repositório.
alter table public.rule add column pix text not null default '' check (length(pix) <= 77 and pix !~ '[[:cntrl:][:space:]]');
revoke update on public.rule from authenticated;
grant update (mode, pct, juntos) on public.rule to authenticated;
create function public.set_pix(p_pix text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.my_role() is distinct from 'admin' then raise exception 'sem permissão' using errcode = '42501'; end if;
  update public.rule set pix = coalesce(p_pix, '') where id = 1;
end $$;
revoke all on function public.set_pix(text) from public, anon;
grant execute on function public.set_pix(text) to authenticated;
