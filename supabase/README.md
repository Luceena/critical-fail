# Supabase — banco, RLS e testes

## Migrações

Os arquivos em `migrations/` rodam **em ordem**:

| Arquivo | Conteúdo |
|---|---|
| `20261129000000_init.sql` | Tabelas iniciais e bucket `vtt-media` (antigo `supabase/init.sql`). |
| `20261129000100_papeis_servidor.sql` | Identidade anônima, papéis em `campaign_members`, RPCs e RLS por papel. **Apaga os dados existentes** (ver abaixo). |
| `20261129000200_revisao_pr3.sql` | Revisão do PR #3: templates presos a tokens ocultos na camada do Mestre, jogador lê só a cena ativa, reroll de Heroic Inspiration no servidor (uma vez por rolagem para jogadores, consumindo a Inspiration do personagem), id de template gerado no servidor, upload no Storage só com sessão e sem sobrescrita (bucket sem policy de update). Não apaga dados. |
| `20261129000300_dono_das_fichas.sql` | RPC `set_character_owner`: o Mestre entrega/retoma fichas; os tokens da ficha acompanham o dono. Não apaga dados. |
| `20261129000400_realtime_privado.sql` | Canais privados do Realtime: policies de `realtime.messages` para `vtt-room`, `vtt-gm-out`, `vtt-gm-in` e `vtt-gm`, e a RPC `fetch_room_log`. Não apaga dados. **Depois do deploy**, desligue "Allow public access" (ver abaixo). |
| `20261129000500_membros.sql` | RPCs `remove_member` e `leave_campaign` (as fichas de quem sai ficam sem dono, com os tokens acompanhando; o último gm é protegido) e `regenerate_invite_code` (o código antigo deixa de valer). Não apaga dados além do vínculo removido. |
| `20261209000000_mapa_tatico_desenho_elevacao.sql` | Estende `player_scene_op` com `set_token_elevation` (-500..500 ft no próprio token), `add_drawing` (`freehand`, `arrow`, `text` com whitelist, limites e id/autoria carimbados no servidor) e `remove_own_drawing` (autor ou gm). Não apaga dados. |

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

## Realtime: canais privados

Todos os canais da mesa usam `private: true`. Quem assina e quem publica em
cada um é decidido pelas policies de `realtime.messages`:

| Canal | Recebe (SELECT) | Publica (INSERT) | Uso |
|---|---|---|---|
| `vtt-room:{id}` | membro | membro | Presença, chat/rolagens públicas, ping, régua, arraste de tokens visíveis, `members:changed` |
| `vtt-gm-out:{id}` | membro | gm | Avisos de cena, combate, cena ativada/apagada e handout |
| `vtt-gm-in:{id}` | gm | membro | Aviso (`{logId}`) de rolagens `blind`/`gm_only` de jogadores |
| `vtt-gm:{id}` | gm | gm | Entre Mestres: tokens ocultos, régua/ping sobre token oculto, logs secretos |

Para dados do banco, a mensagem leva só ids e quem recebe relê do banco (RLS).
O Realtime exige permissão de **leitura** para assinar: o jogador não assina
o `vtt-gm-in` e publica nele pelo envio REST.

**Passos no painel, depois do deploy da migração `000400`:**

1. **Realtime → Settings → desligar "Allow public access"** (só canais privados).
2. Opcional: encurtar a expiração do JWT (**Authentication → Sessions**). O
   Realtime só reavalia as policies ao assinar o canal ou ao receber um JWT
   novo; um Mestre rebaixado continua lendo os canais do gm até reconectar ou
   até o token renovar.

## Contas com e-mail e senha

O login por e-mail e senha convive com o anônimo. Por enquanto **não há
confirmação de e-mail nem "esqueci a senha" por e-mail**: o e-mail embutido do
Supabase só envia para a equipe do projeto.

**Passos no painel:**

1. Authentication → Sign In / Providers → **Email** ativado, com **"Confirm email" desligado**.
2. Tamanho mínimo de senha: **8** (o mesmo de `config.jsonc` e de `src/lib/auth/accountRules.ts`).
3. **Anonymous** continua ativado.
4. **"Secure password change" desligado** enquanto não houver SMTP. A troca de
   senha no app confirma a senha atual antes de chamar `updateUser`.

Criar conta numa sessão anônima usa `updateUser({ email, password })` na
própria sessão, mantendo o mesmo `user_id`, as mesas, o papel e as fichas. O
e-mail nunca é gravado em `campaign_members` nem em tabelas que outros membros
leem.

**Limitação:** sem confirmação, alguém pode se cadastrar com um e-mail que
não é dele. Religue a confirmação quando houver serviço de e-mail.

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
npm run test:rls            # RLS, RPCs, paridade TS × SQL, Realtime, contas e membros
npm run test:realtime       # só os canais do Realtime
npx supabase db reset       # reaplica as migrações do zero, se necessário
npx supabase stop
```

Os testes criam usuários anônimos (gm, player, um usuário sem vínculo e um
cliente sem sessão) e verificam o que cada um lê e escreve. Ficam fora do
`npm test` e do CI comum. Para apontar para outro stack, defina
`SUPABASE_TEST_URL` e `SUPABASE_TEST_ANON_KEY`.

### Realtime local só privado

O `tests/integration/globalSetup.ts` deixa o Realtime local **só privado**
(equivalente a desligar "Allow public access") a cada execução, porque o
`npx supabase start` e qualquer restart do container do Realtime voltam o
tenant para o padrão:

```bash
docker exec supabase_db_tabletop-vtt psql -U supabase_admin -d postgres \
  -c "update _realtime.tenants set private_only = true"
```

O schema `_realtime` pertence ao Supabase: esse ajuste fica no setup dos
testes, **nunca** em `migrations/`. Não reinicie o container depois do
`update` (ele ressemeia o tenant ao subir); a mudança vale sem restart.

`config.jsonc` ativa `enable_anonymous_sign_ins` e eleva o limite local de
sign-ins anônimos por hora (`anonymous_users`) só para a suíte de testes.
