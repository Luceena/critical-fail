# Plano de Implementação — Evolução do Mapa Tático (TableTop VTT)

## Objetivo

Elevar a fluidez e o controle tático do mapa 2D (`react-konva`) para sessões ao vivo de **D&D 5.5e (2024)**, entregando cinco melhorias coordenadas em módulos dedicados (sem reescrever o que já funciona em `TacticalMapStageInner.tsx`) e mantendo **100% de compatibilidade** com o modo **Demo Local** e **Supabase (RLS + `player_scene_op` + Free Tier)**:

1. **Elevação / Voo nos Tokens (3D):** altura em `feet` canônicos (exibida em `ft`/`m`), badge visual no token, controles rápidos no `TargetCard` e distância 3D borda-a-borda.
2. **Rastro de Movimento com Orçamento no Turno e Waypoints:** acúmulo de deslocamento gasto no turno ativo (descontando Exaustão e condições como `Slowed`), curvas com *waypoints* (`W` ou clique direito durante o arraste) e reset automático ao trocar de turno.
3. **Desfazer / Refazer (`Ctrl+Z` / `Ctrl+Y`) no Fog of War:** histórico por cena para o Mestre desfazer pinceladas, retângulos, polígonos e "Cobrir/Revelar Tudo".
4. **Pré-visualização de Cena pelo Mestre ("Mover Mesa para esta Cena"):** separação entre cena publicada para os jogadores (`activeSceneId`) e cena inspecionada/editada pelo Mestre (`viewingSceneId`), com faixa de status no topo do mapa.
5. **Camada de Desenho Livre & Anotações:** caneta livre, setas táticas, rótulos de texto (com input flutuante inline) e borracha com permissões por autor.

---

## Ordem das Camadas no Canvas (Konva)

1. Fundo / Mapa WebP
2. Grade Tática
3. Templates de Área 5.5e + Régua + Rastro de Movimento (`MovementTrailLayer.tsx`)
4. Desenhos & Anotações (`MapDrawingsLayer.tsx`) — posicionado *abaixo* da Névoa para que anotações do Mestre em salas cobertas permaneçam ocultas para jogadores
5. Tokens (com badge de elevação)
6. Fog of War (com histórico Desfazer/Refazer)
7. Pré-visualização de ferramentas (calibração 3x3, polígono, pincel)

---

## Mudanças Planejadas

### 1. Motor Puro & Contratos (`src/types/` e `src/engine/`)
- `src/types/room.ts`: `elevationFeet?: number` em `SceneToken`, união discriminada `MapDrawingItem` (`freehand` | `arrow` | `text`), `drawings?: MapDrawingItem[]` em `TokensStateData`, e extensão de `PlayerSceneOp` (`set_token_elevation`, `add_drawing`, `remove_own_drawing`).
- `src/engine/grid.ts`: `measureTokenGapFeet` com elevação 3D opcional (`aElevationFeet`, `bElevationFeet`) e `measurePolylineDistanceFeet`.
- `src/engine/dnd55e.ts`: `getEffectiveSpeedFeet` com suporte opcional a `conditions` (`Slowed` -10 ft; `Grappled`, `Paralyzed`, `Petrified`, `Restrained`, `Stunned`, `Unconscious` -> 0 ft).
- `src/engine/permissions.ts`: `set_token_elevation`, `add_drawing`, `remove_drawing`, `clear_drawings`.

### 2. Persistência Supabase (`supabase/migrations/`)
- `supabase/migrations/20261209000000_mapa_tatico_desenho_elevacao.sql`: estende `public.player_scene_op` para validar e gravar `set_token_elevation`, `add_drawing` e `remove_own_drawing`.

### 3. Store de Cenas (`src/store/useSceneStore.ts`)
- Ferramentas `draw_freehand`, `draw_arrow`, `draw_text`, `draw_eraser` + `drawingDraft`.
- Pré-visualização de cena (`viewingSceneId`, `selectViewedScene`, `previewScene`, `returnToActiveScene`).
- Pilhas de desfazer/refazer no Fog of War (`fogUndoStacks`, `fogRedoStacks`, `undoFog`, `redoFog`).
- Ações `setTokenElevation`, `addMapDrawing`, `removeMapDrawing`, `clearMapDrawings`.
- Orçamento e rastro de movimento no turno (`turnMovementSpentFeet`, `turnMovementTrails`, `resetTurnMovement`, `commitTokenMove` com `waypointsFeet`).

### 4. Módulos do Canvas & UI (`src/components/vtt/`)
- Novos módulos: `MapDrawingsLayer.tsx`, `MovementTrailLayer.tsx`, `ScenePreviewBanner.tsx`.
- Integrações em `TacticalMapStageInner.tsx`, `TacticalMapToolbar.tsx` e `TargetCard.tsx`.

### 5. Verificação
- Testes unitários em `grid.test.ts`, `dnd55e.test.ts`, `permissions.test.ts` e `src/store/tacticalMapFeatures.test.ts`.
- `npm run typecheck`, `npm run lint`, `npm test` e `npm run build`.
