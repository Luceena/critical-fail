import type {
  ActiveCondition,
  CombatEncounterState,
  CombatantEntry,
  ConditionKey,
  MemberRole,
} from "@/types";

export interface ConditionMetadata {
  readonly key: ConditionKey;
  readonly labelPtBr: string;
  readonly shortBadge: string;
  readonly color: string;
  readonly summaryPtBr: string;
  readonly grantsInitiativeAdvantage?: boolean;
  readonly imposesInitiativeDisadvantage?: boolean;
  readonly grantsAttackAdvantage?: boolean;
  readonly imposesAttackDisadvantage?: boolean;
  readonly breaksConcentration?: boolean;
  readonly speedZero?: boolean;
  readonly speedReductionFeet?: number;
}

export const CONDITION_KEYS: readonly ConditionKey[] = [
  "Blinded",
  "Charmed",
  "Deafened",
  "Frightened",
  "Grappled",
  "Incapacitated",
  "Invisible",
  "Paralyzed",
  "Petrified",
  "Poisoned",
  "Prone",
  "Restrained",
  "Stunned",
  "Unconscious",
  "Vexed",
  "Sapped",
  "Slowed",
] as const;

/**
 * Catálogo completo de Condições do D&D 5.5e (Regras 2024) + tags táticas de Weapon Mastery.
 */
export const CONDITIONS_55E: Readonly<Record<ConditionKey, ConditionMetadata>> =
  {
    Blinded: {
      key: "Blinded",
      labelPtBr: "Cego (Blinded)",
      shortBadge: "CEG",
      color: "#64748b",
      summaryPtBr:
        "Falha em testes que exijam visão; jogadas de ataque contra a criatura têm Vantagem e os ataques dela têm Desvantagem.",
      imposesAttackDisadvantage: true,
    },
    Charmed: {
      key: "Charmed",
      labelPtBr: "Enfeitiçado (Charmed)",
      shortBadge: "ENF",
      color: "#ec4899",
      summaryPtBr:
        "Não pode atacar ou alvejar nocivamente quem o enfeitiçou; o encantador tem Vantagem em testes sociais contra a criatura.",
    },
    Deafened: {
      key: "Deafened",
      labelPtBr: "Surdo (Deafened)",
      shortBadge: "SUR",
      color: "#94a3b8",
      summaryPtBr:
        "Não consegue ouvir e falha automaticamente em qualquer teste de atributo que exija audição.",
    },
    Frightened: {
      key: "Frightened",
      labelPtBr: "Amedrontado (Frightened)",
      shortBadge: "MED",
      color: "#a855f7",
      summaryPtBr:
        "Desvantagem em testes de atributo e ataques enquanto a fonte do medo estiver visível; não pode aproximar-se voluntariamente dela.",
      imposesAttackDisadvantage: true,
    },
    Grappled: {
      key: "Grappled",
      labelPtBr: "Agarrado (Grappled)",
      shortBadge: "AGR",
      color: "#ea580c",
      summaryPtBr:
        "Deslocamento 0; na regra 2024 tem Desvantagem em jogadas de ataque contra qualquer alvo que não seja quem o agarra.",
      speedZero: true,
    },
    Incapacitated: {
      key: "Incapacitated",
      labelPtBr: "Incapacitado (Incapacitated)",
      shortBadge: "INC",
      color: "#dc2626",
      summaryPtBr:
        "Não pode realizar Ações, Ações Bônus ou Reações, perde Concentração imediatamente e tem Desvantagem na Iniciativa (2024).",
      imposesInitiativeDisadvantage: true,
      breaksConcentration: true,
    },
    Invisible: {
      key: "Invisible",
      labelPtBr: "Invisível (Invisible)",
      shortBadge: "INV",
      color: "#38bdf8",
      summaryPtBr:
        "Concede Vantagem na Iniciativa (regra 2024) e nas jogadas de ataque da criatura; ataques contra ela têm Desvantagem se o atacante não puder vê-la.",
      grantsInitiativeAdvantage: true,
      grantsAttackAdvantage: true,
    },
    Paralyzed: {
      key: "Paralyzed",
      labelPtBr: "Paralisado (Paralyzed)",
      shortBadge: "PAR",
      color: "#eab308",
      summaryPtBr:
        "Incapacitado, deslocamento 0, falha automática em saves de FOR e DES; ataques contra têm Vantagem e acertos a até 5 ft são Críticos.",
      imposesInitiativeDisadvantage: true,
      breaksConcentration: true,
      speedZero: true,
    },
    Petrified: {
      key: "Petrified",
      labelPtBr: "Petrificado (Petrified)",
      shortBadge: "PET",
      color: "#78716c",
      summaryPtBr:
        "Incapacitado, deslocamento 0, Resistência a todos os danos, falha automática em saves de FOR e DES e imune a Veneno e Exaustão.",
      imposesInitiativeDisadvantage: true,
      breaksConcentration: true,
      speedZero: true,
    },
    Poisoned: {
      key: "Poisoned",
      labelPtBr: "Envenenado (Poisoned)",
      shortBadge: "ENV",
      color: "#22c55e",
      summaryPtBr:
        "Sofre Desvantagem em jogadas de ataque e testes de atributo.",
      imposesAttackDisadvantage: true,
    },
    Prone: {
      key: "Prone",
      labelPtBr: "Caído (Prone)",
      shortBadge: "CAI",
      color: "#f97316",
      summaryPtBr:
        "Rastejar custa deslocamento extra; ataques da criatura têm Desvantagem; ataques contra têm Vantagem a até 5 ft, senão Desvantagem.",
      imposesAttackDisadvantage: true,
    },
    Restrained: {
      key: "Restrained",
      labelPtBr: "Impedido (Restrained)",
      shortBadge: "IMP",
      color: "#d97706",
      summaryPtBr:
        "Deslocamento 0, ataques contra têm Vantagem, ataques da criatura têm Desvantagem e Desvantagem em salvaguardas de DES.",
      imposesAttackDisadvantage: true,
      speedZero: true,
    },
    Stunned: {
      key: "Stunned",
      labelPtBr: "Atordoado (Stunned)",
      shortBadge: "ATO",
      color: "#f43f5e",
      summaryPtBr:
        "Incapacitado, deslocamento 0, falha automática em salvaguardas de FOR e DES, e ataques contra têm Vantagem.",
      imposesInitiativeDisadvantage: true,
      breaksConcentration: true,
      speedZero: true,
    },
    Unconscious: {
      key: "Unconscious",
      labelPtBr: "Inconsciente (Unconscious)",
      shortBadge: "KO",
      color: "#991b1b",
      summaryPtBr:
        "Incapacitado e Caído, deslocamento 0, falha em FOR e DES; ataques contra têm Vantagem e acertos a até 5 ft são Sucessos Críticos.",
      imposesInitiativeDisadvantage: true,
      breaksConcentration: true,
      speedZero: true,
    },
    Vexed: {
      key: "Vexed",
      labelPtBr: "Alvo de Vex (Vexed)",
      shortBadge: "VEX",
      color: "#10b981",
      summaryPtBr:
        "Weapon Mastery (Vex): o atacante tem Vantagem na próxima jogada de ataque contra esta criatura antes do fim do próximo turno dele.",
    },
    Sapped: {
      key: "Sapped",
      labelPtBr: "Afetado por Sap (Sapped)",
      shortBadge: "SAP",
      color: "#fbbf24",
      summaryPtBr:
        "Weapon Mastery (Sap): sofre Desvantagem na sua próxima jogada de ataque antes do início do próximo turno do atacante.",
      imposesAttackDisadvantage: true,
    },
    Slowed: {
      key: "Slowed",
      labelPtBr: "Desacelerado por Slow (Slowed)",
      shortBadge: "SLW",
      color: "#06b6d4",
      summaryPtBr:
        "Weapon Mastery (Slow): deslocamento reduzido em 10 ft até o início do próximo turno do atacante.",
      speedReductionFeet: 10,
    },
  };

/**
 * Extrai contadores de vantagem e desvantagem na Iniciativa a partir das condições ativas (ex.: `Invisible` em 2024).
 */
export function getInitiativeModifiersFromConditions(
  conditions: readonly ActiveCondition[] = [],
): { advantageCount: number; disadvantageCount: number } {
  let advantageCount = 0;
  let disadvantageCount = 0;

  for (const cond of conditions) {
    const meta = CONDITIONS_55E[cond.key];
    if (meta.grantsInitiativeAdvantage) {
      advantageCount += 1;
    }
    if (meta.imposesInitiativeDisadvantage) {
      disadvantageCount += 1;
    }
  }

  return { advantageCount, disadvantageCount };
}

/**
 * Verifica se alguma condição aplicada quebra Concentração imediatamente (ex.: `Incapacitated`, `Stunned`, `Unconscious`).
 */
export function conditionBreaksConcentration(key: ConditionKey): boolean {
  return Boolean(CONDITIONS_55E[key].breaksConcentration);
}

/**
 * Ordena combatentes de forma determinística:
 * 1) Maior `initiativeTotal`
 * 2) Maior `dexModifier`
 * 3) Menor `tieBreakerOrder` (ordem estável de inserção)
 * 4) `id` lexicográfico como desempate final absoluto
 */
export function sortCombatantsByInitiative(
  combatants: readonly CombatantEntry[],
): CombatantEntry[] {
  return [...combatants].sort((a, b) => {
    if (b.initiativeTotal !== a.initiativeTotal) {
      return b.initiativeTotal - a.initiativeTotal;
    }
    if (b.dexModifier !== a.dexModifier) {
      return b.dexModifier - a.dexModifier;
    }
    if (a.tieBreakerOrder !== b.tieBreakerOrder) {
      return a.tieBreakerOrder - b.tieBreakerOrder;
    }
    return a.id.localeCompare(b.id);
  });
}

/**
 * Decrementa `remainingRounds` de condições temporárias no início do turno do combatente,
 * removendo automaticamente aquelas cuja contagem chega a `0`.
 */
export function tickConditionsAtTurnStart(
  conditions: readonly ActiveCondition[],
): { remaining: ActiveCondition[]; expired: ConditionKey[] } {
  const remaining: ActiveCondition[] = [];
  const expired: ConditionKey[] = [];

  for (const cond of conditions) {
    if (cond.remainingRounds === null) {
      remaining.push({ ...cond });
      continue;
    }
    const nextRounds = cond.remainingRounds - 1;
    if (nextRounds <= 0) {
      expired.push(cond.key);
    } else {
      remaining.push({ key: cond.key, remainingRounds: nextRounds });
    }
  }

  return { remaining, expired };
}

export interface TurnStepOutcome {
  state: CombatEncounterState;
  activeCombatant: CombatantEntry | null;
  expiredConditions: ConditionKey[];
}

/**
 * Avança o encontro para o próximo combatente, incrementando `round` ao completar o ciclo
 * e processando a expiração de condições temporárias no início do novo turno.
 */
export function advanceCombatTurn(
  state: CombatEncounterState,
): TurnStepOutcome {
  if (!state.active || state.combatants.length === 0) {
    return { state, activeCombatant: null, expiredConditions: [] };
  }

  const count = state.combatants.length;
  const nextIndex = (state.activeTurnIndex + 1) % count;
  const nextRound = nextIndex === 0 ? state.round + 1 : state.round;

  const target = state.combatants[nextIndex]!;
  const ticked = tickConditionsAtTurnStart(target.conditions);

  const updatedCombatant: CombatantEntry = {
    ...target,
    conditions: ticked.remaining,
  };

  const nextCombatants = state.combatants.map((c, idx) =>
    idx === nextIndex ? updatedCombatant : c,
  );

  return {
    state: {
      ...state,
      round: nextRound,
      activeTurnIndex: nextIndex,
      combatants: nextCombatants,
    },
    activeCombatant: updatedCombatant,
    expiredConditions: ticked.expired,
  };
}

/**
 * Retrocede um turno na ordem de iniciativa (reduzindo `round` até o mínimo `1` se voltar do índice `0`).
 */
export function rewindCombatTurn(state: CombatEncounterState): TurnStepOutcome {
  if (!state.active || state.combatants.length === 0) {
    return { state, activeCombatant: null, expiredConditions: [] };
  }

  const count = state.combatants.length;
  const prevIndex = (state.activeTurnIndex - 1 + count) % count;
  const prevRound =
    state.activeTurnIndex === 0 ? Math.max(1, state.round - 1) : state.round;

  return {
    state: {
      ...state,
      round: prevRound,
      activeTurnIndex: prevIndex,
    },
    activeCombatant: state.combatants[prevIndex] ?? null,
    expiredConditions: [],
  };
}

export interface ProjectedEncounterView {
  active: boolean;
  round: number;
  visibleCombatants: CombatantEntry[];
  activeCombatantId: string | null;
  activeTokenId: string | null;
  hiddenTurnActive: boolean;
}

/**
 * Aplica Segurança de Visão estrita para o Rastreador de Iniciativa e Mapa:
 * - O Mestre (`gm`) vê todos os combatentes e o turno real.
 * - Jogadores (`player`) NUNCA veem combatentes com `hiddenFromPlayers === true` (ou cujo token esteja oculto na cena),
 *   e se o turno ativo pertencer a um inimigo oculto, `activeCombatantId` e `activeTokenId` ficam `null` com `hiddenTurnActive: true`.
 */
export function projectEncounterForViewer(
  encounter: CombatEncounterState,
  viewerRole: MemberRole,
  hiddenTokenIds: ReadonlySet<string> = new Set(),
): ProjectedEncounterView {
  if (!encounter.active) {
    return {
      active: false,
      round: encounter.round,
      visibleCombatants: [],
      activeCombatantId: null,
      activeTokenId: null,
      hiddenTurnActive: false,
    };
  }

  const isCombatantHidden = (c: CombatantEntry): boolean =>
    Boolean(c.hiddenFromPlayers) ||
    (c.tokenId !== null && hiddenTokenIds.has(c.tokenId));

  const currentActive = encounter.combatants[encounter.activeTurnIndex] ?? null;

  if (viewerRole === "gm") {
    return {
      active: true,
      round: encounter.round,
      visibleCombatants: encounter.combatants,
      activeCombatantId: currentActive?.id ?? null,
      activeTokenId: currentActive?.tokenId ?? null,
      hiddenTurnActive: false,
    };
  }

  const visibleCombatants = encounter.combatants.filter(
    (c) => !isCombatantHidden(c),
  );
  const activeIsHidden = currentActive
    ? isCombatantHidden(currentActive)
    : Boolean(encounter.hiddenTurnActive);

  return {
    active: true,
    round: encounter.round,
    visibleCombatants,
    activeCombatantId: activeIsHidden ? null : (currentActive?.id ?? null),
    activeTokenId: activeIsHidden ? null : (currentActive?.tokenId ?? null),
    hiddenTurnActive: activeIsHidden,
  };
}

// ============================================================================
// Estado de Vida Descritivo (visão dos Jogadores sobre inimigos)
// ============================================================================

export type HealthDescriptorKey = "unhurt" | "wounded" | "bloodied" | "down";

export interface HealthDescriptor {
  readonly key: HealthDescriptorKey;
  readonly labelPtBr: string;
}

const HEALTH_DESCRIPTORS: Readonly<Record<HealthDescriptorKey, string>> = {
  unhurt: "Ileso",
  wounded: "Ferido",
  bloodied: "Muito ferido",
  down: "Caído",
};

/**
 * Converte PV numéricos em um estado descritivo para quem não deve ver números
 * (Jogadores olhando inimigos): Ileso (cheio), Ferido (> 50%), Muito ferido (≤ 50%) e Caído (0).
 */
export function describeHealth(
  hpCurrent: number,
  hpMax: number,
): HealthDescriptor {
  const safeMax = Math.max(1, hpMax);
  const current = Math.max(0, Math.min(hpCurrent, safeMax));
  let key: HealthDescriptorKey;
  if (current <= 0) {
    key = "down";
  } else if (current >= safeMax) {
    key = "unhurt";
  } else if (current * 2 > safeMax) {
    key = "wounded";
  } else {
    key = "bloodied";
  }
  return { key, labelPtBr: HEALTH_DESCRIPTORS[key] };
}
