-- Foto da casa: aparece para quem entrou; só quem administra põe, troca ou remove. Fica em pasta fechada, nunca no repositório.
alter table public.house add column photo text check (photo ~ '^[0-9a-f-]{36}\.jpg$');
revoke update on public.house from authenticated;
grant update (name) on public.house to authenticated;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('casa', 'casa', false, 5242880, array['image/jpeg']);
create policy casa_ver on storage.objects for select to authenticated using (bucket_id = 'casa' and (select private.is_member()));
create policy casa_inc on storage.objects for insert to authenticated with check (bucket_id = 'casa' and (select private.my_role()) = 'admin');
create policy casa_exc on storage.objects for delete to authenticated using (bucket_id = 'casa' and (select private.my_role()) = 'admin');
create function public.set_house_photo(p_photo text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.my_role() is distinct from 'admin' then raise exception 'sem permissão' using errcode = '42501'; end if;
  update public.house set photo = p_photo where id = 1;
end $$;
revoke all on function public.set_house_photo(text) from public, anon;
grant execute on function public.set_house_photo(text) to authenticated;
