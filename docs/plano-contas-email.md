# Plano aprovado — contas com e-mail e senha + gestão de membros

Status: **aprovado**. Branch: `feat/contas-email` (a partir da `main`, com o PR #6 mergeado).

## Escopo

- Login com e-mail e senha, mantendo o anônimo como opção.
- **Sem** confirmação de e-mail e **sem** "esqueci a senha" por e-mail: o e-mail embutido do Supabase só envia para a equipe do projeto. Isso entra quando houver serviço de e-mail.
- Modo demo (sem Supabase): sem mudança.

## 1. Camada de auth

- **`src/lib/auth/accountRules.ts`** (puro, com testes):
  - `validateEmail` e `validatePassword` (mínimo de 8 caracteres);
  - `mapAuthError(code, status)` → mensagem em PT-BR. Casos cobertos: credenciais inválidas, e-mail já cadastrado, limite de tentativas, senha fraca, e-mail inválido, reautenticação exigida, rede.
- **`src/lib/supabase/auth.ts`:**
  - `signInWithEmail`, `signUpWithEmail` e `getAccountInfo() → { userId, email, isAnonymous }`;
  - `convertAnonymousAccount(email, senha)`: chama `updateUser({ email, password })` na própria sessão e mantém o mesmo `user_id`. Se o e-mail já tiver conta, devolve `email_taken` (sem mesclar usuários);
  - `changePassword(senhaAtual, novaSenha)`: confirma a senha atual com `signInWithPassword` e só então chama `updateUser({ password })`. Se o servidor exigir reautenticação, mostra uma mensagem clara: sem serviço de e-mail, não há código de reautenticação;
  - `signOutAccount()`.
- **Captcha:** com o Turnstile ativo, o `captchaToken` vai também no `signUp` e no `signInWithPassword`.
- **`useAccountStore`** (Zustand): guarda `{ status, email, isAnonymous }` e escuta o `onAuthStateChange`. O e-mail fica só em memória: nunca vai para `localStorage`, tabelas ou broadcast.

## 2. Lobby (modo Supabase)

- **Sem sessão:** abas **Entrar** e **Criar conta** (e-mail, senha e nome de exibição).
  - Validação no cliente e erros em PT-BR.
  - "Esqueci a senha": só um texto pedindo para falar com o administrador.
  - Opção secundária **"Continuar sem conta"** (anônimo), com o aviso de que o acesso fica preso a este navegador.
- **Criar conta numa sessão anônima:** converte a sessão. Se o e-mail já tiver conta, explica e oferece "Entrar com essa conta", avisando que as mesas da sessão anônima ficam para trás.
- **Com sessão:**
  - menu da conta;
  - **"Minhas mesas"**: lidas do servidor por consulta com RLS (`campaign_members` com `campaigns`, filtrando pelo meu `user_id`), com o papel em cada uma e o botão Entrar;
  - formulários de criar e entrar em mesa, usando o nome de exibição como padrão.

## 3. Menu da conta (no lobby e no popover "Mesa")

- **Conta com e-mail:**
  - mostra o e-mail (só para o próprio usuário);
  - "Trocar senha": senha atual, senha nova e confirmação;
  - "Sair".
- **Conta anônima:**
  - selo "Conta anônima" e o botão **"Criar conta para não perder suas mesas"**;
  - "Sair" pede uma confirmação extra, porque a sessão anônima se perde.
- **Ao sair:**
  - desconecta a sala e limpa as stores;
  - apaga do `localStorage` e do `sessionStorage` todo o cache de campanha (chaves `tabletop-vtt:*`: campanhas, cenas, fichas, logs, encontro, bestiário, notas, handouts, presença, participante da aba);
  - preserva só as preferências neutras (`tabletop-vtt-preferences`: unidade ft/m);
  - volta ao lobby.

## 4. Migração `20261129000500_membros.sql`

- **`release_member_characters(campaign_id, member_id)`**, função interna: deixa sem dono as fichas do membro e acompanha os tokens nas cenas e na camada do Mestre (`retag_character_tokens`).
- **`remove_member(p_member_id)`:**
  - só o gm chama;
  - trava as linhas de gm da campanha e recusa com `last_gm` se o alvo for o último gm;
  - libera as fichas e apaga o vínculo.
- **`leave_campaign(p_campaign_id)`:** o próprio membro sai; o último gm não pode sair; as fichas são liberadas.
- **`regenerate_invite_code(p_campaign_id)`:**
  - só o gm chama;
  - gera um código novo com `generate_invite_code(8)` (8 caracteres sem ambíguos), tentando de novo em caso de colisão (`unique`);
  - o código antigo deixa de funcionar.
- **Convenção:** `revoke ... from public, anon` e `grant ... to authenticated`; a função interna fica revogada para todos.

## 5. Sala

- **Lista de membros do Mestre:** "Remover da mesa", com confirmação.
- **Qualquer membro:** "Sair da mesa". Para o último gm, o botão fica desativado com a explicação.
- **Código de convite:**
  - o Mestre vê o código e o botão **"Gerar novo código"**, com a confirmação: "quem ainda não entrou vai precisar do código novo";
  - depois de remover alguém, a UI sugere gerar um código novo.
- **O removido**, ao receber `members:changed`: relê o vínculo, desconecta o transporte e vê "Você foi removido desta mesa".

## 6. Privacidade

O e-mail nunca é gravado em `campaign_members` nem em nada que outros membros leiam. O nome na mesa continua sendo o `display_name` por campanha.

## 7. Testes

**Unitários:**
- validação e mapeamento de erros;
- conversão de conta anônima (`updateUser`, nunca `signUp`) e o caso `email_taken`;
- trocar senha (confirma a senha atual antes de chamar `updateUser`);
- sair limpa o cache e preserva as preferências;
- stores: remover, sair da mesa e o removido desconectando.

**`test:rls`:**
- **Auth:**
  - cadastro sem confirmação;
  - senha com menos de 8 caracteres é recusada;
  - anônimo convertido mantém o `user_id` e os vínculos e entra de novo com e-mail e senha;
  - conversão para um e-mail que já existe falha.
- **Membros:**
  - o gm remove;
  - o jogador não remove ninguém;
  - o último gm não pode ser removido nem sair;
  - fichas e tokens ficam sem dono;
  - o removido perde o acesso às tabelas e aos canais do Realtime ao reconectar.
- **Convite:** o código antigo falha no `join_campaign`; o jogador não consegue regenerar.
- **Listagem e privacidade:** "Minhas mesas" lista só as minhas; o e-mail não aparece para outros membros.

**Config local:** `minimum_password_length` = 8.

## 8. PR: passos no painel

1. Authentication → Sign In / Providers → **Email** ativado, com **"Confirm email" DESLIGADO**.
2. Tamanho mínimo de senha: **8**.
3. **Anonymous** continua ativado.
4. **"Secure password change" desligado** enquanto não houver SMTP.
5. Rodar a migração `000500`.

**Limitações conhecidas:**
- sem confirmação, alguém pode se cadastrar com um e-mail que não é dele. Religar a confirmação quando houver serviço de e-mail;
- sem "esqueci a senha" por e-mail;
- a autorização do Realtime fica em cache para o removido até reconectar ou renovar o JWT;
- o removido pode voltar com o código antigo até o Mestre gerar um novo.
