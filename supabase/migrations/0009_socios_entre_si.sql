-- Sócios que contam juntos: um não deve nada ao outro, e só acertam com quem está fora do grupo.
alter table public.rule add column juntos text[] not null default '{}' check (juntos <@ array['a','b','c','d','e','f','g','h','i','j','k','l']);
