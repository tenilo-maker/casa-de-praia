# Casa da Lagoa

Aplicativo web para os sócios de uma casa: calendário de reservas, despesas com rateio, acerto de contas e bloco de notas.

- Página estática: `index.html`, `app.js`, `estilo.css`. Não há etapa de build.
- Banco, login e fotos: Supabase. A estrutura e as regras de acesso estão em `supabase/migrations`.
- `supabase/functions/entrar` envia o código de entrada por e-mail. Usa os segredos `GMAIL_USER` e `GMAIL_PASS`, que ficam só no Supabase.
- `supabase/functions/acessos` cuida dos convites e envia o passo a passo de instalação; `supabase/functions/avisos` envia as notificações e o e-mail das reservas. Os links dos e-mails usam o segredo opcional `SITE_URL`; sem ele, vale o endereço do GitHub Pages.
- `supabase/functions/acessos` cria convites e altera acessos. Só quem é administrador pode usá-la.
- `supabase/functions/avisos` envia as notificações de celular.
- `config.js` guarda o endereço e a chave pública do banco. Nunca coloque aqui a chave secreta.

Perfis: administrador e sócio veem tudo; zelador vê o calendário e as listas de comprar e arrumar.
