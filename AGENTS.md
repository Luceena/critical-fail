# AGENTS.md — Diretrizes Arquiteturais e Regras de Domínio (TableTop VTT)

Este documento define as convenções obrigatórias para qualquer agente ou desenvolvedor trabalhando neste repositório em todas as sessões futuras.

---

## 1. Propósito do Projeto

**TableTop VTT** é um Virtual Tabletop (VTT) Web moderno, leve e tático, projetado especificamente para **D&D 5.5e (regras de 2024)** e sistemas d20 semelhantes.

- **Foco:** Substituir o Roll20 com fluidez, baixa latência e UX tática escura em mesas que já utilizam **Discord para voz/vídeo**.
- **Escopo explícito de mídia:** **Sem áudio ou vídeo embutido (sem WebRTC de voz/câmera)**. Toda largura de banda e CPU do cliente são dedicadas ao canvas tático, fichas, automação de combate e rolagem de dados.
- **Infraestrutura alvo:** Execução **100% gratuita** nos planos Free Tier da **Vercel** (hospedagem Next.js) + **Supabase** (Auth, Postgres via Drizzle ORM, Realtime Broadcast e Storage).

---

## 2. Convenção de Idioma (UI Híbrida PT-BR + Inglês Técnico 5.5e)

1. **Interface Geral em Português (PT-BR):**
   - Toda a navegação, rótulos de ficha, atributos (*Força, Destreza, Constituição, Inteligência, Sabedoria, Carisma*), perícias (*Acrobacia, Furtividade, Percepção*, etc.), tipos de ação (*Ação, Ação Bônus, Reação*), estados da UI, mensagens de erro e rastreador de combate devem estar em **Português (PT-BR)**.
   - Formatação numérica de exibição segue o padrão brasileiro (vírgula decimal, ex.: `1,5 m`, `4,5 m`).
2. **Termos Específicos do D&D 5.5e (2024) Mantidos em Inglês:**
   - Manobras, maestrias de arma e mecânicas exclusivas introduzidas ou padronizadas na revisão de 2024 permanecem **em Inglês** para evitar traduções ambíguas na mesa:
     - **`Weapon Mastery`** e suas propriedades: `Cleave`, `Graze`, `Nick`, `Push`, `Sap`, `Slow`, `Topple`, `Vex`
     - **`Heroic Inspiration`**
     - **`Emanation`** (área de efeito ancorada na origem)
     - **`Bastion`** (sistema de fortalezas/turnos de Bastion)
     - **`D20 Test`** (termo guarda-chuva para jogadas de ataque, testes de atributo e salvaguardas, quando referenciado tecnicamente)

---

## 3. Regras Obrigatórias do D&D 5.5e (2024)

Toda automação de regras implementada em `src/engine/` deve respeitar rigorosamente o livro de regras de 2024:

1. **Unidade Espacial Canônica (`feet`):**
   - Todo valor espacial no banco de dados, estado interno e `src/engine/` é **armazenado exclusivamente em `feet` (`ft`)**, onde **`5 ft = 1 quadrado = 1.5 m`**.
   - A conversão para metros (`m`) ocorre **apenas na camada de apresentação/input** por meio de `src/engine/units.ts` (`feetToMeters`, `metersToFeet`, `formatDistance`) respeitando a preferência global do usuário no Zustand (`usePreferencesStore`).
2. **Exaustão (Níveis 1 a 6):**
   - Níveis válidos: `0` (sem exaustão) até `6` (morte imediata no nível `6`).
   - Penalidade em **`D20 Tests`**: **`-2 * nível`** aplicado automaticamente em todas as jogadas de ataque, testes de atributo/perícia e salvaguardas (incluindo salvaguardas de Concentração).
   - Penalidade de **Deslocamento**: **`-5 ft * nível`** (`-1,5 m * nível`) aplicado ao deslocamento da criatura.
3. **Concentração Automática:**
   - Ao sofrer dano enquanto concentra, a Classe de Dificuldade (CD) da salvaguarda de Constituição é calculada automaticamente como:
     `CD = max(10, floor(dano / 2))` (respeitando o teto oficial de CD 30 da edição 2024 quando aplicável).
4. **Pontos de Vida Temporários (PV Temporários) Não Cumulativos:**
   - PV Temporários **nunca se somam**. Ao receber uma nova fonte de PV Temporários, aplica-se `max(pvTempAtual, pvTempNovo)` (ou escolha explícita do jogador, tendo o maior valor como padrão).

---

## 4. Diretrizes de Free Tier (Vercel + Supabase)

Para evitar estouro de franquia de Storage, Egress, Realtime Messages ou conexões de banco:

1. **Compressão WebP no Cliente antes do Upload:**
   - Nenhum mapa, retrato ou token (PNG/JPEG) deve ser enviado bruto ao Supabase Storage. Toda imagem deve passar primeiro pelo compressor client-side em `src/lib/media/webp.ts` (`compressImageToWebP`).
2. **Realtime com Throttle e Persistência Apenas no Commit:**
   - Movimentação contínua de tokens, ponteiros e régua durante `onDragMove` deve trafegar apenas via **Supabase Realtime Broadcast** (efêmero, sem gravar no banco) com **throttle de ~60ms** (~16 updates/s).
   - A escrita definitiva no **Postgres** ocorre **exclusivamente ao finalizar a ação** (`onDragEnd` / confirmação de movimento).
3. **Suporte Obrigatório a Modo Local / Demo:**
   - Se `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` não estiverem configuradas (`isSupabaseConfigured() === false`), a aplicação **não deve quebrar**; deve operar de forma funcional em modo local/demo (estado em memória + `localStorage`).

---

## 5. Arquitetura de Pastas e Regras Estritas de Código

### Estrutura Base (`src/`)
- `src/engine/` — Motor puro de regras, rolagem de dados, geometria de grade e unidades (`ft`/`m`). **Zero dependência de React, DOM ou Next.js.** Toda lógica aqui deve possuir testes unitários com **Vitest**.
- `src/components/vtt/` — Canvas tático 2D (Konva), grade, tokens, Fog of War e régua de medição.
- `src/components/sheet/` — Fichas de personagens e monstros (D&D 5.5e).
- `src/components/combat/` — Rastreador de iniciativa, condições, recursos de turno e Action Bar.
- `src/lib/supabase/` — Clientes Supabase e detecção segura de modo `supabase` vs `local-demo`.
- `src/lib/media/` — Compressão e preparação de mídia no navegador (WebP).
- `src/store/` — Stores globais em **Zustand** (incluindo preferência `ft` | `m`).
- `src/types/` — Contratos TypeScript compartilhados em todo o projeto.

### Regras Inegociáveis de Implementação
1. **Zero `any`:** TypeScript estrito (`strict: true`) e `@typescript-eslint/no-explicit-any: "error"`. Use tipos explícitos, uniões discriminadas ou `unknown` com *type guards*.
2. **Konva sempre Client-Only (`ssr: false`):** Componentes que importam `konva` ou `react-konva` **devem obrigatoriamente** ser carregados via `next/dynamic` com `{ ssr: false }` dentro de um Client Component (`"use client"`), evitando falhas de SSR no Node/Vercel.
3. **Qualidade Contínua:** Antes de concluir qualquer entrega, `npm run typecheck`, `npm run lint` e `npm test` devem passar sem erros.
