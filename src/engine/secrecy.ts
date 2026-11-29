import type {
  CombatEncounterState,
  CombatantEntry,
  PlacedAreaTemplate,
  SceneToken,
  TacticalScene,
} from "@/types";

/**
 * Separação de segredos do Mestre (sem dependência de React/DOM).
 *
 * No modo Supabase, tokens com `hiddenFromPlayers` vivem em `scene_gm_layers`
 * e o encontro completo em `campaign_gm_private`; jogadores só recebem as
 * projeções abaixo. As funções SQL equivalentes (`project_encounter`,
 * `advance_encounter_turn`) têm paridade verificada em `tests/integration`.
 */

export interface SplitSceneTokens {
  visibleTokens: SceneToken[];
  hiddenTokens: SceneToken[];
}

export function isTokenHidden(
  token: Pick<SceneToken, "hiddenFromPlayers">,
): boolean {
  return Boolean(token.hiddenFromPlayers);
}

/** Separa os tokens da cena em visíveis (tabela `scenes`) e ocultos (camada do Mestre). */
export function splitHiddenTokens(
  tokens: readonly SceneToken[],
): SplitSceneTokens {
  const visibleTokens: SceneToken[] = [];
  const hiddenTokens: SceneToken[] = [];
  for (const token of tokens) {
    if (isTokenHidden(token)) {
      hiddenTokens.push(token);
    } else {
      visibleTokens.push(token);
    }
  }
  return { visibleTokens, hiddenTokens };
}

export interface SplitTemplates {
  visibleTemplates: PlacedAreaTemplate[];
  hiddenTemplates: PlacedAreaTemplate[];
}

/**
 * Templates presos (`attachedTokenId`) a um token oculto também são segredo:
 * revelariam a posição do token. Espelha a separação em `gm_save_scene`.
 */
export function splitHiddenTemplates(
  templates: readonly PlacedAreaTemplate[],
  hiddenTokenIds: ReadonlySet<string>,
): SplitTemplates {
  const visibleTemplates: PlacedAreaTemplate[] = [];
  const hiddenTemplates: PlacedAreaTemplate[] = [];
  for (const template of templates) {
    if (template.attachedTokenId && hiddenTokenIds.has(template.attachedTokenId)) {
      hiddenTemplates.push(template);
    } else {
      visibleTemplates.push(template);
    }
  }
  return { visibleTemplates, hiddenTemplates };
}

/**
 * Recompõe a cena do Mestre: tokens/templates visíveis seguidos dos ocultos
 * (sem duplicar ids). Tokens vindos da camada oculta ficam com
 * `hiddenFromPlayers: true`.
 */
export function mergeHiddenTokens(
  scene: TacticalScene,
  hiddenTokens: readonly SceneToken[],
  hiddenTemplates: readonly PlacedAreaTemplate[] = [],
): TacticalScene {
  if (hiddenTokens.length === 0 && hiddenTemplates.length === 0) {
    return scene;
  }
  const hiddenIds = new Set(hiddenTokens.map((t) => t.id));
  const hiddenTemplateIds = new Set(hiddenTemplates.map((t) => t.id));
  const visible = scene.tokensState.tokens.filter((t) => !hiddenIds.has(t.id));
  const visibleTemplates = (scene.tokensState.templates ?? []).filter(
    (t) => !hiddenTemplateIds.has(t.id),
  );
  return {
    ...scene,
    tokensState: {
      ...scene.tokensState,
      tokens: [
        ...visible,
        ...hiddenTokens.map((t) => ({ ...t, hiddenFromPlayers: true })),
      ],
      templates: [...visibleTemplates, ...hiddenTemplates],
    },
  };
}

/** Cena como um jogador deve recebê-la: sem tokens ocultos nem templates presos a eles. */
export function projectSceneForPlayers(scene: TacticalScene): TacticalScene {
  const { visibleTokens, hiddenTokens } = splitHiddenTokens(
    scene.tokensState.tokens,
  );
  if (hiddenTokens.length === 0) {
    return scene;
  }
  const { visibleTemplates } = splitHiddenTemplates(
    scene.tokensState.templates ?? [],
    new Set(hiddenTokens.map((t) => t.id)),
  );
  return {
    ...scene,
    tokensState: {
      ...scene.tokensState,
      tokens: visibleTokens,
      templates: visibleTemplates,
    },
  };
}

function isCombatantHidden(
  combatant: CombatantEntry,
  hiddenTokenIds: ReadonlySet<string>,
): boolean {
  return (
    Boolean(combatant.hiddenFromPlayers) ||
    (combatant.tokenId !== null && hiddenTokenIds.has(combatant.tokenId))
  );
}

/**
 * Encontro como gravado em `campaigns.encounter_state` (visível a jogadores):
 * - remove combatentes ocultos (flag própria ou token oculto);
 * - se o turno ativo é de um oculto: `activeTurnIndex = -1` e `hiddenTurnActive = true`;
 * - caso contrário, `activeTurnIndex` é remapeado para a lista visível.
 *
 * Espelha `public.project_encounter(jsonb, text[])`.
 */
export function projectEncounterForPlayers(
  encounter: CombatEncounterState,
  hiddenTokenIds: ReadonlySet<string> = new Set(),
): CombatEncounterState {
  const base: CombatEncounterState = { ...encounter };
  delete base.hiddenTurnActive;
  const visible = encounter.combatants.filter(
    (c) => !isCombatantHidden(c, hiddenTokenIds),
  );
  const activeIndex = encounter.activeTurnIndex;
  const active =
    activeIndex >= 0 ? (encounter.combatants[activeIndex] ?? null) : null;

  if (!active) {
    return { ...base, combatants: visible, activeTurnIndex: 0 };
  }
  if (isCombatantHidden(active, hiddenTokenIds)) {
    return {
      ...base,
      combatants: visible,
      activeTurnIndex: -1,
      hiddenTurnActive: true,
    };
  }
  const remapped = visible.findIndex((c) => c.id === active.id);
  return {
    ...base,
    combatants: visible,
    activeTurnIndex: Math.max(0, remapped),
  };
}
