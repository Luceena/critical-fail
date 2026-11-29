# Supabase — banco, RLS e testes

## Migrações

Os arquivos em `migrations/` rodam **em ordem**:

| Arquivo | Conteúdo |
|---|---|
| `20261129000000_init.sql` | Tabelas iniciais e bucket `vtt-media` (antigo `supabase/init.sql`). |
| `20261129000100_papeis_servidor.sql` | Identidade anônima, papéis em `campaign_members`, RPCs e RLS por papel. **Apaga os dados existentes** (ver abaixo). |
| `20261129000200_revisao_pr3.sql` | Revisão do PR #3: templates presos a tokens ocultos na camada do Mestre, jogador lê só a cena ativa, reroll de Heroic Inspiration no servidor (uma vez por rolagem para jogadores, consumindo a Inspiration do personagem), id de template gerado no servidor, upload no Storage só com sessão e sem sobrescrita (bucket sem policy de update). Não apaga dados. |
| `20261129000300_dono_das_fichas.sql` | RPC `set_character_owner`: o Mestre entrega/retoma fichas; os tokens da ficha acompanham o dono. Não apaga dados. |

**Projeto na nuvem (SQL Editor):** cole e rode cada arquivo, na ordem acima.
**Supabase CLI:** `npx supabase db push` (projeto linkado) ou `npx supabase db reset` (local).

### ⚠️ A migração de papéis apaga os dados

`20261129000100_papeis_servidor.sql` começa com `truncate table public.campaigns cascade;`.
Campanhas anteriores não têm dono identificável (não havia autenticação) e ficariam
inacessíveis pela RLS. O `cascade` apaga também membros, fichas, cenas e logs.

#### Preservar uma campanha existente (opcional)

1. Comente a linha do `truncate` antes de rodar a migração.
2. Rode a migração. As linhas antigas de `campaign_members` (sem `user_id`) são
   descartadas pelo `delete` explícito logo abaixo do `truncate`.
3. Abra o app uma vez (isso cria seu usuário anônimo) e copie o seu `id` em
   **Authentication → Users**.
4. No SQL Editor, como `postgres`:

   ```sql
   insert into public.campaign_members (campaign_id, user_id, display_name, role, color)
   values ('<id-da-campanha>', '<seu-user-id>', 'Mestre', 'gm', '#f59e0b');
   insert into public.campaign_gm_private (campaign_id) values ('<id-da-campanha>')
   on conflict do nothing;
   ```

   O código de convite precisa ter 8+ caracteres do alfabeto
   `ABCDEFGHJKMNPQRSTUVWXYZ23456789`. Se o antigo não servir, atualize
   `campaigns.invite_code` antes (a restrição `campaigns_invite_code_format` recusa o restante).

## Usuários anônimos: cuidado ao limpar

`campaign_members.user_id` referencia `auth.users` com **`on delete cascade`**.
Apagar usuários anônimos no painel (**Authentication → Users**, ou uma limpeza
automática de usuários anônimos antigos) **apaga em cascata os vínculos deles,
inclusive o de Mestre**. Uma campanha cujo único Mestre foi apagado fica sem
ninguém capaz de administrá-la. Para recuperar, insira um novo vínculo `gm` como
no passo 4 acima.

A identidade anônima fica no `localStorage` do navegador: trocar de navegador ou
limpar os dados do site cria um usuário novo, sem os vínculos anteriores.

## Testes de RLS (Supabase local)

Pré-requisito: Docker.

```bash
npx supabase start          # sobe o stack local e aplica as migrações
npm run test:rls            # RLS, RPCs e paridade TS × SQL
npx supabase db reset       # reaplica as migrações do zero, se necessário
npx supabase stop
```

Os testes criam usuários anônimos (gm, player, um usuário sem vínculo e um
cliente sem sessão) e verificam o que cada um lê e escreve. Ficam fora do
`npm test` e do CI comum. Para apontar para outro stack, defina
`SUPABASE_TEST_URL` e `SUPABASE_TEST_ANON_KEY`.

`config.jsonc` ativa `enable_anonymous_sign_ins` e eleva o limite local de
sign-ins anônimos por hora (`anonymous_users`) só para a suíte de testes.
