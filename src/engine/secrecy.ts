import type {
  CombatEncounterState,
  CombatantEntry,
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

/**
 * Recompõe a cena do Mestre: tokens visíveis seguidos dos ocultos (sem duplicar ids).
 * Tokens vindos da camada oculta são sempre marcados com `hiddenFromPlayers: true`.
 */
export function mergeHiddenTokens(
  scene: TacticalScene,
  hiddenTokens: readonly SceneToken[],
): TacticalScene {
  if (hiddenTokens.length === 0) {
    return scene;
  }
  const hiddenIds = new Set(hiddenTokens.map((t) => t.id));
  const visible = scene.tokensState.tokens.filter((t) => !hiddenIds.has(t.id));
  return {
    ...scene,
    tokensState: {
      ...scene.tokensState,
      tokens: [
        ...visible,
        ...hiddenTokens.map((t) => ({ ...t, hiddenFromPlayers: true })),
      ],
    },
  };
}

/** Cena como um jogador deve recebê-la: sem tokens ocultos. */
export function projectSceneForPlayers(scene: TacticalScene): TacticalScene {
  const { visibleTokens, hiddenTokens } = splitHiddenTokens(
    scene.tokensState.tokens,
  );
  if (hiddenTokens.length === 0) {
    return scene;
  }
  return {
    ...scene,
    tokensState: { ...scene.tokensState, tokens: visibleTokens },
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
