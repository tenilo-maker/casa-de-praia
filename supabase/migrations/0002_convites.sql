-- Convites: link de uso único para a pessoa escolher a própria senha. Só a função "acessos" lê esta tabela.
create table public.invites (
  code_hash text primary key,
  username text not null unique check (username ~ '^[a-z0-9._-]{3,30}$'),
  name text not null check (length(name) between 1 and 40),
  role text not null check (role in ('admin','socio','zelador')),
  partner_id text references public.partners(id),
  expires_at timestamptz not null default now() + interval '30 days'
);
alter table public.invites enable row level security;
revoke all on public.invites from anon, authenticated;
grant all on public.invites to service_role;
