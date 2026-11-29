# Plano aprovado — PR (b): canais privados do Realtime

Status: **aprovado, ainda não implementado**. Branch: `feat/realtime-privado` (a partir da `main`, com os PRs #3, #4 e #5 mergeados).

## Contexto

Hoje o broadcast do canal `vtt-room:{id}` entrega tudo a todos: cenas com tokens ocultos, combatentes ocultos, rolagens cegas e `gm_only` e o snapshot completo. O banco já está protegido pelos PRs #3 e #4; falta o Realtime.

**Princípio:** o broadcast **não tem identidade verificada do remetente**. Quem pode publicar em cada canal é decidido só pelas policies de `realtime.messages`. Para tudo que é autoritativo, o broadcast é só uma **notificação**: quem recebe relê o dado do banco, que tem RLS e autoria verificada. Payload completo só vai em eventos efêmeros e de baixo risco (arrastar, ping, régua, presença).

O modo demo (sem Supabase) continua com o `BroadcastChannel` local, como hoje.

## Pontos confirmados

1. **O jogador consegue assinar o `vtt-gm-in`, mas não recebe nada.** Segundo a documentação do Supabase, para entrar em um canal de broadcast basta ter permissão de leitura **ou** de escrita no tópico, e o jogador precisa de INSERT no `vtt-gm-in` para enviar. O teste prova que o jogador assina o `vtt-gm-in` mas não recebe nenhuma mensagem, e que **não consegue assinar o `vtt-gm`**.
2. **Autorização em cache:** o Realtime só reavalia as policies ao assinar o canal ou ao receber um JWT novo. Um membro rebaixado continua lendo os canais do gm até reconectar ou até o JWT renovar. Mitigações:
   - o cliente reassina os canais ao receber `members:changed` (vale para cliente honesto);
   - passo **opcional** no painel: encurtar a expiração do JWT.

   Fica registrado como limitação conhecida.
3. **Cena e encontro só por id, com releitura do banco.** O `vtt-gm-out` leva notificações (`scene:changed {sceneId}`, `encounter:changed`, `scene:activated {sceneId}`) e o cliente relê do banco, onde a RLS já entrega a versão projetada. O único payload completo no `vtt-gm-out` é o handout, que ainda não está no banco (vai no PR (c)). Ele é seguro porque só o gm publica nesse canal e porque o conteúdo é o que o Mestre decidiu mostrar.

## Acréscimos aprovados

1. **Rolagem `blind` ou `gm_only` de jogador:** o próprio autor vê o cartão na hora, a partir do retorno do insert, sem depender do broadcast. No caso de `blind`, o cartão mostra "Rolagem cega enviada ao Mestre"; no caso de `gm_only`, mostra o resultado.
2. **Régua e ping do Mestre:** se o ponto inicial ou final estiver sobre um token oculto, ou dentro da área de um, o evento vai **só pelo `vtt-gm`**, nunca pelo `vtt-room`. Isso entra no `buildWireMessage` e nos testes unitários.
3. **Stack local só privado:** se for preciso ajustar o schema `_realtime` para o Supabase local aceitar só canais privados, o ajuste fica no **script de setup dos testes** e no `supabase/README.md`, **nunca em `supabase/migrations/`**.

## Canais (todos com `private: true`)

O id da campanha é extraído do tópico com `split_part(realtime.topic(), ':', 2)`. O id de campanha não pode conter `:`, garantido pela migração `000100`.

| Canal | SELECT (receber / assinar) | INSERT (enviar) | `extension` | Uso |
|---|---|---|---|---|
| `vtt-room:{id}` | `is_campaign_member` | `is_campaign_member` | `broadcast`, `presence` | Presença, chat e rolagens públicas, ping, régua, arraste de tokens visíveis, `members:changed` |
| `vtt-gm-out:{id}` | `is_campaign_member` | `is_campaign_gm` | `broadcast` | Notificações de cena, névoa, combate, cena ativada/apagada e handout |
| `vtt-gm-in:{id}` | `is_campaign_gm` | `is_campaign_member` | `broadcast` | Notificação (`{logId}`) de rolagens `blind`/`gm_only` de jogadores |
| `vtt-gm:{id}` | `is_campaign_gm` | `is_campaign_gm` | `broadcast` | Entre Mestres: arraste de tokens ocultos, régua/ping sobre token oculto, logs secretos do gm |

## Migração `20261129000400_realtime_privado.sql`

- Policies de `realtime.messages` (`to authenticated`) por canal e por `extension`, conforme a tabela acima, usando `is_campaign_member` e `is_campaign_gm`.
- Nova RPC `fetch_room_log(p_log_id)`: relê **uma** linha com a mesma projeção de `fetch_room_logs`. Para quem não é gm, a rolagem `blind` vem mascarada e a `gm_only` só aparece para o autor. Segue a convenção de `revoke ... from public, anon` e `grant ... to authenticated`.

## Roteamento (modo Supabase)

Em todos os eventos de dados do banco, o remetente grava no banco **antes** de notificar.

| Evento | gm envia por | Jogador envia por | Conteúdo | Quem recebe faz |
|---|---|---|---|---|
| Presença | room | room | participante | Como hoje, mais releitura de membros (PR #5) |
| Arraste de token visível | room | room | payload efêmero | Aplica |
| Arraste de token **oculto** | **gm** | — | payload efêmero | Aplica |
| Régua e ping | room, **ou gm se tocar token oculto** | room | payload efêmero | Aplica |
| Chat/rolagem `public` (nova ou rerrolada) | room | room | `{logId}` | Relê com `fetch_room_log` |
| `gm_only` / `blind` | gm | **gm-in** | `{logId}` | O Mestre relê com `fetch_room_log`; o autor já exibe o cartão a partir do retorno do insert |
| Ficha alterada ou apagada | room | room | `{characterId}` | Relê a ficha; se sumiu, remove |
| Cena alterada | **gm-out** | room | `{sceneId}` | Relê pela RLS (o gm recebe com a camada oculta) |
| Cena ativada ou apagada | gm-out | — | `{sceneId}` | Busca a cena ativa ou remove a apagada |
| Encontro | gm-out | room | `{}` | gm relê `campaign_gm_private`; jogador relê `encounter_state` |
| Handout | gm-out | — | handout ou `null` | Aplica |
| `members:changed` | room | room | `{}` | Relê os membros |
| `room:request_sync` | room | room | `{}` | **Só o gm responde, pelo gm-out**, com o handout atual |

- A resposta ao `request_sync` não carrega mais snapshot de cena, logs ou encontro. O jogador sem Mestre online continua hidratando do banco.
- Qualquer membro pode publicar uma notificação no `vtt-room`. O pior efeito é forçar uma releitura, que tem debounce.
- A rolagem cega de jogador não aparece ao vivo para os outros jogadores, nem mascarada; o cartão mascarado só surge na próxima hidratação. O autor vê o próprio cartão na hora (acréscimo 1).

## Cliente

- **`src/lib/supabase/client.ts` e `auth.ts`:** chamar `supabase.realtime.setAuth(access_token)` depois de garantir a sessão, e repetir em `onAuthStateChange` nos eventos `TOKEN_REFRESHED` e `SIGNED_IN`. Os canais só são criados depois do primeiro `setAuth`.
- **`src/lib/realtime/channelRouting.ts`** (novo, puro):
  - `topicsFor(campaignId)`;
  - `buildWireMessage(event, sender)`, que devolve `{ channel, message }` ou `null`; recebe o papel do remetente e, para régua e ping, os tokens ocultos da cena;
  - `isGmOnlyChannel()`.
- **`roomTransport.ts`, modo Supabase:**
  - todos assinam `vtt-room` (com presença) e `vtt-gm-out`;
  - o gm assina também `vtt-gm-in` e `vtt-gm`;
  - o jogador envia para o `vtt-gm-in` pelo envio REST de broadcast, sem assinar;
  - todos os canais com `config.private: true`;
  - os canais são reassinados quando o papel muda;
  - o modo demo continua com o `BroadcastChannel` e os payloads de hoje.
- **Stores:**
  - `sendRoll` e `sendChatMessage` notificam depois do insert, e o autor exibe o cartão a partir do retorno do insert;
  - o `persistSceneChange` do gm notifica depois do `gm_save_scene`;
  - fichas notificam depois do update;
  - os handlers de recebimento passam a reler do banco, com debounce curto por chave.

## Testes

**Unitários (CI):**
- `buildWireMessage`:
  - canal certo para cada evento e papel;
  - nenhum payload carrega cena, encontro, log ou ficha;
  - arraste de token oculto só vai para o `vtt-gm`;
  - régua e ping do gm que começam, terminam ou caem dentro da área de um token oculto só vão para o `vtt-gm` (acréscimo 2);
  - jogador nunca publica em `vtt-gm-out` nem em `vtt-gm`.
- Handlers: uma notificação dispara releitura com debounce e nunca aplica payload de dado do banco.
- Rolagem `blind`/`gm_only` de jogador: o cartão do autor aparece a partir do retorno do insert (acréscimo 1).

**Integração (`tests/integration/realtime.test.ts`):** roda com `npm run test:rls`, mais um alias `test:realtime`, com `npx supabase start`. Casos:
- o jogador **não assina o `vtt-gm`**; um usuário de fora **não assina nenhum** dos quatro canais;
- o jogador **assina o `vtt-gm-in`, mas não recebe** a mensagem que outro jogador envia lá; o Mestre recebe;
- a mensagem que o jogador envia no `vtt-gm-out` **não chega a ninguém**;
- o Mestre salva uma cena com token oculto e notifica no `vtt-gm-out`; o jogador recebe, relê e **não vê o token oculto** nem o template preso a ele;
- rolagem `blind` de jogador: chega ao Mestre, que relê o resultado completo, e **não chega ao outro jogador**;
- um canal público (sem `private: true`) é recusado no stack local.

O Supabase local roda com Realtime **só privado**, equivalente a desligar "Allow public access". Se for preciso ajustar o schema `_realtime`, isso fica no script de setup dos testes e no `supabase/README.md`, nunca em `supabase/migrations/` (acréscimo 3).

## Conteúdo do PR

- **Passos no painel:**
  1. Rodar a migração `20261129000400_realtime_privado.sql`.
  2. **Depois do deploy:** Realtime → Settings → desligar **"Allow public access"**.
  3. Opcional: encurtar a expiração do JWT, para que o rebaixamento de um Mestre valha mais rápido nos canais.
- **Limitações conhecidas:**
  - a autorização fica em cache até reconectar ou renovar o JWT;
  - a rolagem cega de jogador não aparece ao vivo para os outros jogadores;
  - as releituras aumentam o egress (estimativa: 100 a 200 MB por sessão longa com 5 jogadores, dentro do Free Tier);
  - ainda não há coluna `version` para edição concorrente de cena.

## Fora deste PR

- Coluna `version` para edição concorrente de cena (fica para o próximo PR).
