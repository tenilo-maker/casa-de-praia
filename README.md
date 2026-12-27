# Casa da Lagoa

Aplicativo web para os sócios de uma casa: calendário de reservas, despesas com rateio, acerto de contas e bloco de notas.

- Página estática: `index.html`, `app.js`, `estilo.css`. Não há etapa de build.
- Banco, login e fotos: Supabase. A estrutura e as regras de acesso estão em `supabase/migrations`.
- `supabase/functions/acessos` cria e altera acessos. Só quem é administrador pode usá-la.
- `config.js` guarda o endereço e a chave pública do banco. Nunca coloque aqui a chave secreta.

Perfis: administrador e sócio veem tudo; zelador vê o calendário e as listas de comprar e arrumar.
