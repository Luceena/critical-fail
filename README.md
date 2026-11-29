# TableTop VTT · D&D 5.5e (Regras 2024)

Um **Virtual Tabletop (VTT) Web** moderno, tático e ultraleve, projetado para **D&D 5.5e (2024)** e sistemas d20 semelhantes. Criado para substituir o Roll20 com baixa latência em grupos que já utilizam **Discord para voz/vídeo** (sem WebRTC de áudio/câmera embutido), executando **100% gratuitamente** nos planos Free Tier da **Vercel** + **Supabase**.

---

## Principais Recursos do MVP

- **Motor Puro D&D 5.5e (`src/engine/`):**
  - Avaliador de dados completo (`1d20 + 5`, `2d20kh1`, `2d20kl1`, `4d6kh3`, rótulos `[slashing]`/`[fire]`, **Dano Crítico** dobrando dados e rerrolagem via **`Heroic Inspiration`**).
  - Automação nativa das regras de 2024: **Exaustão (1 a 6)** aplicando `-2 * nível` em todos os `D20 Tests` e `-5 ft * nível` no deslocamento; **CD de Concentração automática** `min(30, max(10, floor(dano / 2)))`; **PV Temporários** não cumulativos; **Descanso Longo (2024)** recuperando 100% dos PV e 100% dos Dados de Vida; catálogo completo de **`Weapon Mastery`** (`Cleave`, `Graze`, `Nick`, `Push`, `Sap`, `Slow`, `Topple`, `Vex`) e **17 Condições** (incluindo `Invisible` concedendo vantagem na Iniciativa).
  - Escala espacial canônica em `feet` (`5 ft = 1 quadrado = 1,5 m`), com alternância instantânea **Pés (`ft`) ↔ Metros (`m`)** em toda a interface no padrão numérico PT-BR.
- **Mapa Tático 2D em 5 Camadas (`react-konva`, Client-Only):**
  1. **Mapa & Cenas:** fundos procedurais (*Cripta*, *Floresta*, *Arcano*, *Taverna*) ou upload de mapas comprimidos automaticamente para **WebP** no navegador (`<= 2560px`).
  2. **Grade & Calibrador Visual 3x3:** alinhamento automático arrastando sobre 3x3 quadrados da arte do mapa.
  3. **Régua, Ping & Áreas Automáticas de Magias 5.5e:** régua em tempo real, Ping animado e templates de `Cone`, `Sphere`, `Cube`, `Line` e **`Emanation`** — magias preparadas como *Guardiões Espirituais*, *Bola de Fogo* e *Mãos Flamejantes* acoplam `Emanation` ou armam o posicionamento de área automaticamente no grid ao conjurar (removendo auras de concentração automaticamente se ela terminar!).
  4. **Tokens Conectados às Fichas (Estilo Roll20):** jogadores podem posicionar seus próprios tokens sem duplicatas (`+ Colocar Token no Mapa`), com espelhamento ao vivo de PV, PV Temp, Exaustão, Concentração, anel dourado de turno ativo e badges de condições (duplo-clique abre a ficha!).
  5. **Fog of War (Névoa de Guerra):** 100% opaca para Jogadores e 55% translúcida para o Mestre, com ferramentas de Retângulo, Polígono e Pincel Circular.
- **Fichas Interativas, Turn Order Flutuante & Escudo do Mestre:**
  - 4 personagens prontos de nível 5 (Guerreiro, Maga, Ladino e Clériga), Action Bar viva (Economia de Ação + Poção de Cura como Ação Bônus `2d4 + 2`) e Importar/Exportar JSON.
  - **Turn Order Flutuante (Estilo Roll20):** rolagens de **Iniciativa** na barra ou ficha entram e ordenam automaticamente no painel flutuante (com edição manual do valor, segurança de visão `hiddenFromPlayers` e disparo automático de Salvaguarda de Concentração no chat).
  - **Escudo do Mestre:** Bestiário compatível com SRD 5.2 (5 monstros prontos + criador + Importar/Exportar JSON), Notas Secretas e *Handouts* ilustrados sincronizados em modal para toda a mesa.

---

## 1. Rodando Localmente (Modo Demo Multi-Abas — Zero Configuração)

Você **não precisa** configurar conta no Supabase para testar tudo localmente. Quando as variáveis de ambiente estão ausentes, o VTT ativa automaticamente o **Modo Demo Local** (`BroadcastChannel` + `localStorage` + `IndexedDB` para imagens WebP).

```bash
npm install
npm run dev
```

1. Acesse [http://localhost:3000](http://localhost:3000) e clique em **"Abrir Mesa Demo Rápida"** (código `CRIPTA55`).
2. **Teste Multi-Abas em Tempo Real:** copie a URL da sala (`/campaign/mesa-demo-55e`) e abra uma **segunda aba lado a lado**:
   - Na **Aba 1**, mantenha o seletor superior em **Mestre** (veja os inimigos através da névoa translúcida de 55%, abra o **Escudo do Mestre**, inicie o combate ou envie um *Handout*).
   - Na **Aba 2**, alterne o seletor superior para **Jogador** (veja a névoa 100% opaca ocultando os monstros, faça uma rolagem cega `/blind 1d20 + 6` e observe o mascaramento `Rolagem cega enviada ao Mestre (??)` enquanto a Aba 1 recebe o valor real!).

---

## 2. Configurando o Supabase (Free Tier)

Para sincronizar mesas entre jogadores remotos pela internet:

1. Crie um projeto gratuito em [https://supabase.com](https://supabase.com).
2. Em **Authentication -> Sign In / Providers**, ative **Allow anonymous sign-ins** (o papel Mestre/Jogador é vinculado ao usuário anônimo).
3. No **SQL Editor**, rode **em ordem** os arquivos de [`supabase/migrations/`](./supabase/migrations/). Detalhes, captcha e avisos em [`supabase/README.md`](./supabase/README.md).
   - Isso cria as tabelas, as políticas RLS por papel, as RPCs e o bucket público `vtt-media` limitado a arquivos `image/webp`.
4. Em **Project Settings -> API**, copie a **Project URL** e a chave pública **`anon` / `public`**.
5. Crie um arquivo `.env.local` na raiz do projeto (baseado no [`.env.example`](./.env.example)):

```env
NEXT_PUBLIC_SUPABASE_URL="https://SEU-PROJETO.supabase.co"
NEXT_PUBLIC_SUPABASE_ANON_KEY="SUA-CHAVE-ANON-PUBLICA"
DATABASE_URL="postgresql://postgres.[ref]:[senha]@aws-0-sa-east-1.pooler.supabase.com:6543/postgres"
```

---

## 3. Deploy Gratuito na Vercel + Keep-Alive (`/api/health`)

1. Suba este repositório para o GitHub e importe-o em [https://vercel.com/new](https://vercel.com/new) (Framework Preset: **Next.js**).
2. Adicione `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` e `DATABASE_URL` em **Settings -> Environment Variables** na Vercel e conclua o deploy.
3. **Evitando Pausa de 7 Dias do Supabase Free Tier:**
   - O projeto já expõe o endpoint leve `GET /api/health` (`src/app/api/health/route.ts`), que realiza um ping rápido na API REST do Supabase quando configurado.
   - Você pode configurar um **Vercel Cron** gratuito (1x a cada 3–5 dias) adicionando um `vercel.json` na raiz ou usando um monitor gratuito (ex.: UptimeRobot / cron-job.org) apontando para `https://seu-dominio.vercel.app/api/health`:

```json
{
  "crons": [
    {
      "path": "/api/health",
      "schedule": "0 12 */4 * *"
    }
  ]
}
```

---

## Scripts de Desenvolvimento e Qualidade

```bash
npm run dev        # Servidor de desenvolvimento Next.js (Turbopack)
npm run typecheck  # Verificação estrita TypeScript (tsc --noEmit)
npm run lint       # ESLint (zero uso de any e regras React Hooks)
npm test           # Suíte de testes unitários no Vitest
npm run build      # Build otimizado de produção Next.js
```

---

## Licença

Distribuído sob a licença **MIT** — consulte o arquivo [`LICENSE`](./LICENSE) para mais detalhes.
