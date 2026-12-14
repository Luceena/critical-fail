import type {
  AbilityKey,
  ActiveCondition,
  ConditionKey,
  D20TestKind,
  ExhaustionLevel,
  ProficiencyRank,
  RandomNumberGenerator,
  RollMode,
  SkillKey,
  WeaponMastery,
} from "@/types/vtt";
import { rollDice, type RollResult } from "./dice";

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

// ============================================================================
// 1. Atributos e Proficiência (PT-BR)
// ============================================================================

export interface AbilityMetadata {
  readonly key: AbilityKey;
  readonly name: string;
  readonly abbr: string;
}

export const ABILITY_KEYS: readonly AbilityKey[] = [
  "str",
  "dex",
  "con",
  "int",
  "wis",
  "cha",
] as const;

export const ABILITIES_PT_BR: Readonly<Record<AbilityKey, AbilityMetadata>> = {
  str: { key: "str", name: "Força", abbr: "FOR" },
  dex: { key: "dex", name: "Destreza", abbr: "DES" },
  con: { key: "con", name: "Constituição", abbr: "CON" },
  int: { key: "int", name: "Inteligência", abbr: "INT" },
  wis: { key: "wis", name: "Sabedoria", abbr: "SAB" },
  cha: { key: "cha", name: "Carisma", abbr: "CAR" },
};

export type AbilityScores = Readonly<Record<AbilityKey, number>>;

/**
 * Calcula o modificador de atributo padrão d20: `Math.floor((score - 10) / 2)`.
 */
export function getAbilityModifier(score: number): number {
  return normalizeZero(Math.floor((score - 10) / 2));
}

/**
 * Calcula o Bônus de Proficiência oficial para níveis de personagem `1` a `20`.
 */
export function getProficiencyBonus(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > 20) {
    throw new RangeError(
      `O nível do personagem deve ser um inteiro entre 1 e 20 (recebido: ${String(level)}).`,
    );
  }
  return Math.ceil(level / 4) + 1;
}

/**
 * Calcula a parcela do Bônus de Proficiência segundo o grau de proficiência.
 */
export function getProficiencyContribution(
  proficiencyBonus: number,
  rank: ProficiencyRank,
): number {
  switch (rank) {
    case "none":
      return 0;
    case "half":
      return Math.floor(proficiencyBonus / 2);
    case "proficient":
      return proficiencyBonus;
    case "expertise":
      return proficiencyBonus * 2;
  }
}

// ============================================================================
// 2. Catálogo das 18 Perícias em PT-BR
// ============================================================================

export interface SkillMetadata {
  readonly key: SkillKey;
  readonly name: string;
  readonly ability: AbilityKey;
}

export const SKILL_KEYS: readonly SkillKey[] = [
  "acrobatics",
  "animal_handling",
  "arcana",
  "athletics",
  "deception",
  "history",
  "insight",
  "intimidation",
  "investigation",
  "medicine",
  "nature",
  "perception",
  "performance",
  "persuasion",
  "religion",
  "sleight_of_hand",
  "stealth",
  "survival",
] as const;

export const SKILLS_PT_BR: Readonly<Record<SkillKey, SkillMetadata>> = {
  acrobatics: { key: "acrobatics", name: "Acrobacia", ability: "dex" },
  animal_handling: {
    key: "animal_handling",
    name: "Lidar com Animais",
    ability: "wis",
  },
  arcana: { key: "arcana", name: "Arcanismo", ability: "int" },
  athletics: { key: "athletics", name: "Atletismo", ability: "str" },
  deception: { key: "deception", name: "Enganação", ability: "cha" },
  history: { key: "history", name: "História", ability: "int" },
  insight: { key: "insight", name: "Intuição", ability: "wis" },
  intimidation: { key: "intimidation", name: "Intimidação", ability: "cha" },
  investigation: {
    key: "investigation",
    name: "Investigação",
    ability: "int",
  },
  medicine: { key: "medicine", name: "Medicina", ability: "wis" },
  nature: { key: "nature", name: "Natureza", ability: "int" },
  perception: { key: "perception", name: "Percepção", ability: "wis" },
  performance: { key: "performance", name: "Atuação", ability: "cha" },
  persuasion: { key: "persuasion", name: "Persuasão", ability: "cha" },
  religion: { key: "religion", name: "Religião", ability: "int" },
  sleight_of_hand: {
    key: "sleight_of_hand",
    name: "Prestidigitação",
    ability: "dex",
  },
  stealth: { key: "stealth", name: "Furtividade", ability: "dex" },
  survival: { key: "survival", name: "Sobrevivência", ability: "wis" },
};

export interface CalculateSkillBonusParams {
  skill: SkillKey;
  abilityScores: AbilityScores;
  level: number;
  rank?: ProficiencyRank;
  abilityOverride?: AbilityKey;
  flatBonus?: number;
}

/**
 * Calcula o bônus total de uma perícia (modificador de atributo + grau de proficiência + bônus fixo).
 */
export function calculateSkillBonus({
  skill,
  abilityScores,
  level,
  rank = "none",
  abilityOverride,
  flatBonus = 0,
}: CalculateSkillBonusParams): number {
  const abilityKey = abilityOverride ?? SKILLS_PT_BR[skill].ability;
  const abilityMod = getAbilityModifier(abilityScores[abilityKey]);
  const profBonus = getProficiencyBonus(level);
  const profPart = getProficiencyContribution(profBonus, rank);

  return normalizeZero(abilityMod + profPart + flatBonus);
}

// ============================================================================
// 3. Testes d20 (D20 Tests) e Exaustão 5.5e (2024)
// ============================================================================

export const EXHAUSTION_D20_PENALTY_PER_LEVEL = -2;
export const EXHAUSTION_SPEED_PENALTY_FEET_PER_LEVEL = 5;
export const LETHAL_EXHAUSTION_LEVEL: ExhaustionLevel = 6;

function assertValidExhaustion(exhaustion: number): asserts exhaustion is ExhaustionLevel {
  if (!Number.isInteger(exhaustion) || exhaustion < 0 || exhaustion > 6) {
    throw new RangeError(
      `Nível de Exaustão inválido (${String(exhaustion)}): esperado inteiro de 0 a 6.`,
    );
  }
}

export interface RollModeSources {
  advantageCount?: number;
  disadvantageCount?: number;
  advantageSources?: readonly string[];
  disadvantageSources?: readonly string[];
}

/**
 * Resolve vantagem vs desvantagem segundo o D&D 5.5e:
 * qualquer quantidade >= 1 de ambos os lados cancela-se mutuamente para rolagem normal (`1d20`).
 */
export function resolveRollMode(sources: RollModeSources = {}): RollMode {
  const totalAdv =
    (sources.advantageCount ?? 0) + (sources.advantageSources?.length ?? 0);
  const totalDis =
    (sources.disadvantageCount ?? 0) +
    (sources.disadvantageSources?.length ?? 0);

  if (totalAdv > 0 && totalDis > 0) {
    return "normal";
  }
  if (totalAdv > 0) {
    return "advantage";
  }
  if (totalDis > 0) {
    return "disadvantage";
  }
  return "normal";
}

export interface D20TestParams extends RollModeSources {
  kind?: D20TestKind;
  abilityModifier: number;
  proficiencyBonus?: number;
  flatBonus?: number;
  exhaustion?: ExhaustionLevel;
  /** Classe de Armadura (CA) em ataques ou Classe de Dificuldade (CD) em testes/salvaguardas. */
  target?: number;
  rng?: RandomNumberGenerator;
}

export interface D20TestResult {
  kind: D20TestKind;
  rollMode: RollMode;
  roll: RollResult;
  naturalRoll: number;
  netModifier: number;
  exhaustion: ExhaustionLevel;
  exhaustionPenalty: number;
  isDeadByExhaustion: boolean;
  total: number;
  isCriticalSuccess: boolean;
  isCriticalFailure: boolean;
  target?: number;
  succeeded?: boolean;
}

/**
 * Executa um `D20 Test` (ataque, teste de atributo/perícia ou salvaguarda) aplicando
 * automaticamente as regras do D&D 5.5e (2024), incluindo penalidade `-2 * exaustão`.
 */
export function performD20Test({
  kind = "ability_check",
  abilityModifier,
  proficiencyBonus = 0,
  flatBonus = 0,
  exhaustion = 0,
  advantageCount,
  disadvantageCount,
  advantageSources,
  disadvantageSources,
  target,
  rng = Math.random,
}: D20TestParams): D20TestResult {
  assertValidExhaustion(exhaustion);

  const rollMode = resolveRollMode({
    advantageCount,
    disadvantageCount,
    advantageSources,
    disadvantageSources,
  });

  const exhaustionPenalty = normalizeZero(
    exhaustion * EXHAUSTION_D20_PENALTY_PER_LEVEL,
  );
  const netModifier = normalizeZero(
    abilityModifier + proficiencyBonus + flatBonus + exhaustionPenalty,
  );

  const dicePart =
    rollMode === "advantage"
      ? "2d20kh1"
      : rollMode === "disadvantage"
        ? "2d20kl1"
        : "1d20";

  const modPart =
    netModifier > 0
      ? ` + ${netModifier}`
      : netModifier < 0
        ? ` - ${Math.abs(netModifier)}`
        : "";

  const roll = rollDice(`${dicePart}${modPart}`, rng);
  const keptDie = roll.groups[0]?.rolls.find((die) => !die.discarded);
  const naturalRoll = keptDie?.value ?? 0;

  let succeeded: boolean | undefined;
  if (target !== undefined) {
    if (kind === "attack") {
      if (roll.isCriticalSuccess) {
        succeeded = true;
      } else if (roll.isCriticalFailure) {
        succeeded = false;
      } else {
        succeeded = roll.total >= target;
      }
    } else {
      succeeded = roll.total >= target;
    }
  }

  const result: D20TestResult = {
    kind,
    rollMode,
    roll,
    naturalRoll,
    netModifier,
    exhaustion,
    exhaustionPenalty,
    isDeadByExhaustion: exhaustion === LETHAL_EXHAUSTION_LEVEL,
    total: roll.total,
    isCriticalSuccess: roll.isCriticalSuccess,
    isCriticalFailure: roll.isCriticalFailure,
  };

  if (target !== undefined) {
    result.target = target;
    result.succeeded = succeeded;
  }

  return result;
}

// ============================================================================
// 4. Deslocamento Efetivo (`feet`)
// ============================================================================

const ZERO_SPEED_CONDITIONS: ReadonlySet<ConditionKey> = new Set([
  "Grappled",
  "Paralyzed",
  "Petrified",
  "Restrained",
  "Stunned",
  "Unconscious",
]);

/**
 * Calcula o deslocamento efetivo em `feet` aplicando `-5 ft * exaustão`, reduções extras
 * e condições ativas (`Slowed` = `-10 ft`; imobilizantes como `Grappled`/`Restrained` = `0`),
 * retornando `0` caso chegue a `0` ou caso a criatura esteja no nível 6 de Exaustão.
 */
export function getEffectiveSpeedFeet(
  baseSpeedFeet: number,
  exhaustion: ExhaustionLevel = 0,
  extraSpeedReductionFeet = 0,
  conditions?: readonly ActiveCondition[],
): number {
  assertValidExhaustion(exhaustion);
  if (exhaustion === LETHAL_EXHAUSTION_LEVEL) {
    return 0;
  }
  let conditionReduction = 0;
  if (conditions && conditions.length > 0) {
    for (const cond of conditions) {
      if (ZERO_SPEED_CONDITIONS.has(cond.key)) {
        return 0;
      }
      if (cond.key === "Slowed") {
        conditionReduction += 10;
      }
    }
  }
  const reduced =
    baseSpeedFeet -
    exhaustion * EXHAUSTION_SPEED_PENALTY_FEET_PER_LEVEL -
    extraSpeedReductionFeet -
    conditionReduction;
  return Math.max(0, normalizeZero(reduced));
}

// ============================================================================
// 5. Pontos de Vida, PV Temporários e Concentração Automática (2024)
// ============================================================================

export const CONCENTRATION_DC_MIN = 10;
export const CONCENTRATION_DC_MAX = 30;

export interface HealthState {
  hpCurrent: number;
  hpMax: number;
  hpTemp: number;
}

export interface ApplyDamageOptions {
  isConcentrating?: boolean;
}

export interface DamageApplicationResult extends HealthState {
  tempHpAbsorbed: number;
  hpLost: number;
  droppedToZeroHp: boolean;
  concentrationSaveRequired: boolean;
  concentrationDc: number | null;
}

/**
 * Regra de PV Temporários não cumulativos: aplica sempre `Math.max(currentTempHp, incomingTempHp)`.
 */
export function applyTempHp(
  currentTempHp: number,
  incomingTempHp: number,
): number {
  if (currentTempHp < 0 || incomingTempHp < 0) {
    throw new RangeError("Pontos de Vida Temporários não podem ser negativos.");
  }
  return Math.max(currentTempHp, incomingTempHp);
}

/**
 * Calcula a CD oficial da salvaguarda de Constituição para manter Concentração no D&D 5.5e (2024):
 * `Math.min(30, Math.max(10, Math.floor(damage / 2)))`.
 */
export function calculateConcentrationDc(damage: number): number {
  if (damage < 0) {
    throw new RangeError("O dano não pode ser negativo.");
  }
  return Math.min(
    CONCENTRATION_DC_MAX,
    Math.max(CONCENTRATION_DC_MIN, Math.floor(damage / 2)),
  );
}

/**
 * Aplica dano absorvendo primeiro nos PV Temporários, limitando PV atuais no piso `0`
 * e calculando automaticamente a exigência e a CD de Concentração caso aplicável.
 */
export function applyDamage(
  state: HealthState,
  damage: number,
  options: ApplyDamageOptions = {},
): DamageApplicationResult {
  if (damage < 0) {
    throw new RangeError("O dano aplicado não pode ser negativo.");
  }

  if (damage === 0) {
    return {
      hpCurrent: state.hpCurrent,
      hpMax: state.hpMax,
      hpTemp: state.hpTemp,
      tempHpAbsorbed: 0,
      hpLost: 0,
      droppedToZeroHp: state.hpCurrent === 0,
      concentrationSaveRequired: false,
      concentrationDc: null,
    };
  }

  const tempHpAbsorbed = Math.min(state.hpTemp, damage);
  const hpTemp = state.hpTemp - tempHpAbsorbed;
  const remainingDamage = damage - tempHpAbsorbed;
  const hpCurrent = Math.max(0, state.hpCurrent - remainingDamage);
  const hpLost = state.hpCurrent - hpCurrent;
  const concentrationSaveRequired = Boolean(options.isConcentrating);

  return {
    hpCurrent,
    hpMax: state.hpMax,
    hpTemp,
    tempHpAbsorbed,
    hpLost,
    droppedToZeroHp: hpCurrent === 0,
    concentrationSaveRequired,
    concentrationDc: concentrationSaveRequired
      ? calculateConcentrationDc(damage)
      : null,
  };
}

/**
 * Aplica cura aos PV atuais respeitando o teto `hpMax` e mantendo `hpTemp` inalterado.
 */
export function applyHealing(state: HealthState, healing: number): HealthState {
  if (healing < 0) {
    throw new RangeError("A quantidade de cura não pode ser negativa.");
  }
  return {
    hpCurrent: Math.min(state.hpMax, state.hpCurrent + healing),
    hpMax: state.hpMax,
    hpTemp: state.hpTemp,
  };
}

// ============================================================================
// 6. Catálogo e Helpers de Weapon Mastery (Nomes em Inglês, Resumo em PT-BR)
// ============================================================================

export interface WeaponMasteryMetadata {
  readonly name: WeaponMastery;
  readonly triggerPtBr: string;
  readonly summaryPtBr: string;
  readonly pushDistanceFeet?: number;
  readonly speedReductionFeet?: number;
  readonly requiresSavingThrow?: AbilityKey;
}

export const WEAPON_MASTERIES: Readonly<
  Record<WeaponMastery, WeaponMasteryMetadata>
> = {
  Cleave: {
    name: "Cleave",
    triggerPtBr: "Ao acertar um ataque corpo a corpo",
    summaryPtBr:
      "Permite realizar um ataque corpo a corpo extra contra uma segunda criatura a até 5 ft da primeira e dentro do seu alcance (sem somar modificador positivo de atributo ao dano, 1x por turno).",
  },
  Graze: {
    name: "Graze",
    triggerPtBr: "Ao errar uma jogada de ataque",
    summaryPtBr:
      "Causa dano à criatura igual ao modificador do atributo usado na jogada de ataque (mínimo 0), do mesmo tipo de dano da arma.",
  },
  Nick: {
    name: "Nick",
    triggerPtBr: "Ao atacar com arma de propriedade Leve",
    summaryPtBr:
      "Transfere o ataque extra da propriedade Leve da Ação Bônus para parte da própria ação de Ataque (1x por turno).",
  },
  Push: {
    name: "Push",
    triggerPtBr: "Ao acertar uma criatura Grande ou menor",
    summaryPtBr:
      "Empurra o alvo em até 10 ft em linha reta para longe do atacante.",
    pushDistanceFeet: 10,
  },
  Sap: {
    name: "Sap",
    triggerPtBr: "Ao acertar uma criatura",
    summaryPtBr:
      "A criatura atingida sofre Desvantagem na sua próxima jogada de ataque antes do início do próximo turno do atacante.",
  },
  Slow: {
    name: "Slow",
    triggerPtBr: "Ao acertar uma criatura e causar dano",
    summaryPtBr:
      "Reduz o deslocamento do alvo em 10 ft até o início do próximo turno do atacante (não cumulativo).",
    speedReductionFeet: 10,
  },
  Topple: {
    name: "Topple",
    triggerPtBr: "Ao acertar uma criatura",
    summaryPtBr:
      "Força uma salvaguarda de Constituição (CD = 8 + Bônus de Proficiência + Modificador de Atributo); em caso de falha, o alvo fica Caído.",
    requiresSavingThrow: "con",
  },
  Vex: {
    name: "Vex",
    triggerPtBr: "Ao acertar uma criatura e causar dano",
    summaryPtBr:
      "Concede Vantagem na sua próxima jogada de ataque contra essa criatura antes do fim do seu próximo turno.",
  },
};

/**
 * Calcula o dano da maestria `Graze` ao errar um ataque: `Math.max(0, abilityMod)`.
 */
export function calculateGrazeDamage(abilityMod: number): number {
  return Math.max(0, normalizeZero(abilityMod));
}

/**
 * Calcula a CD da salvaguarda de Constituição da maestria `Topple`: `8 + profBonus + abilityMod`.
 */
export function calculateToppleSaveDc(
  profBonus: number,
  abilityMod: number,
): number {
  return 8 + profBonus + abilityMod;
}

// ============================================================================
// 7. Descanso Curto e Descanso Longo (Regras 2024)
// ============================================================================

export interface RestCharacterState extends HealthState {
  hitDiceRemaining: number;
  hitDiceMax: number;
  exhaustion: ExhaustionLevel;
}

export interface ShortRestOptions {
  diceToSpend: number;
  hitDieSides: number;
  conModifier: number;
  rng?: RandomNumberGenerator;
}

/**
 * Aplica um Descanso Curto segundo o D&D 5.5e (2024), gastando Dados de Vida disponíveis.
 * Cada Dado de Vida gasto recupera no mínimo `1` PV (`Math.max(1, dado + modCON)`).
 */
export function applyShortRest(
  state: RestCharacterState,
  {
    diceToSpend,
    hitDieSides,
    conModifier,
    rng = Math.random,
  }: ShortRestOptions,
): RestCharacterState {
  if (!Number.isInteger(diceToSpend) || diceToSpend < 0) {
    throw new RangeError("A quantidade de Dados de Vida gastos não pode ser negativa.");
  }

  const actualSpent = Math.min(diceToSpend, state.hitDiceRemaining);
  let totalHealed = 0;

  for (let i = 0; i < actualSpent; i += 1) {
    const dieRoll = rollDice(`1d${hitDieSides}`, rng);
    totalHealed += Math.max(1, dieRoll.total + conModifier);
  }

  return {
    ...state,
    hpCurrent: Math.min(state.hpMax, state.hpCurrent + totalHealed),
    hitDiceRemaining: state.hitDiceRemaining - actualSpent,
  };
}

/**
 * Aplica um Descanso Longo segundo a regra atualizada do D&D 5.5e (2024):
 * - Recupera todos os Pontos de Vida (`hpCurrent = hpMax`)
 * - Expira Pontos de Vida Temporários (`hpTemp = 0`)
 * - Recupera TODOS os Dados de Vida gastos (`hitDiceRemaining = hitDiceMax`)
 * - Reduz `exhaustion` em 1 nível (mínimo `0`)
 */
export function applyLongRest(state: RestCharacterState): RestCharacterState {
  assertValidExhaustion(state.exhaustion);
  const nextExhaustion = Math.max(0, state.exhaustion - 1) as ExhaustionLevel;

  return {
    hpCurrent: state.hpMax,
    hpMax: state.hpMax,
    hpTemp: 0,
    hitDiceRemaining: state.hitDiceMax,
    hitDiceMax: state.hitDiceMax,
    exhaustion: nextExhaustion,
  };
}
