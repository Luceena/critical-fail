import type {
  AbilityKey,
  ActionEconomyState,
  CharacterClassKey,
  CharacterSheetData,
  CharacterWeapon,
  ExhaustionLevel,
  SpellCircle,
  SpellSlotPool,
} from "@/types";
import { formatParsedExpression, parseDiceExpression } from "./dice";
import {
  ABILITY_KEYS,
  applyLongRest,
  calculateGrazeDamage,
  calculateToppleSaveDc,
  getAbilityModifier,
  getProficiencyBonus,
  getProficiencyContribution,
} from "./dnd55e";

export const MAX_ATTUNED_ITEMS = 3;

export class CharacterImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CharacterImportError";
  }
}

export interface ResolvedWeaponAttack {
  abilityModifier: number;
  proficiencyBonus: number;
  magicBonus: number;
  totalAttackBonus: number;
  resolvedDamageFormula: string;
  grazeDamage: number | null;
  toppleSaveDc: number | null;
}

/**
 * Monta os bônus de ataque, fórmula final de dano (incluindo modificador de atributo + bônus mágico)
 * e parâmetros mecânicos de `Graze` / `Topple` para uma arma de personagem D&D 5.5e.
 */
export function buildWeaponAttackStats(
  sheet: CharacterSheetData,
  weapon: CharacterWeapon,
): ResolvedWeaponAttack {
  const abilityModifier = getAbilityModifier(
    sheet.abilityScores[weapon.ability],
  );
  const fullProficiency = getProficiencyBonus(sheet.level);
  const proficiencyBonus = weapon.proficient ? fullProficiency : 0;
  const magicBonus = weapon.magicBonus;
  const totalAttackBonus = abilityModifier + proficiencyBonus + magicBonus;
  const damageModifierDelta = abilityModifier + magicBonus;

  let resolvedDamageFormula: string;
  try {
    const parsed = parseDiceExpression(weapon.damageFormula);
    resolvedDamageFormula = formatParsedExpression(
      parsed.groups,
      parsed.modifier + damageModifierDelta,
    );
  } catch {
    const signStr =
      damageModifierDelta > 0
        ? ` + ${damageModifierDelta}`
        : damageModifierDelta < 0
          ? ` - ${Math.abs(damageModifierDelta)}`
          : "";
    resolvedDamageFormula = `${weapon.damageFormula.trim()}${signStr}`;
  }

  return {
    abilityModifier,
    proficiencyBonus,
    magicBonus,
    totalAttackBonus,
    resolvedDamageFormula,
    grazeDamage:
      weapon.weaponMastery === "Graze"
        ? calculateGrazeDamage(abilityModifier)
        : null,
    toppleSaveDc:
      weapon.weaponMastery === "Topple"
        ? calculateToppleSaveDc(fullProficiency, abilityModifier)
        : null,
  };
}

/**
 * Calcula o bônus de salvaguarda de um atributo (sem Exaustão, que entra em `performD20Test`).
 */
export function calculateSavingThrowBonus(
  sheet: CharacterSheetData,
  ability: AbilityKey,
): number {
  const mod = getAbilityModifier(sheet.abilityScores[ability]);
  const prof = getProficiencyBonus(sheet.level);
  const rank = sheet.savingThrows[ability] ?? "none";
  return mod + getProficiencyContribution(prof, rank);
}

/**
 * Calcula o bônus de Iniciativa (override explícito ou modificador de Destreza).
 */
export function calculateInitiativeBonus(sheet: CharacterSheetData): number {
  if (sheet.initiativeBonusOverride !== undefined) {
    return sheet.initiativeBonusOverride;
  }
  return getAbilityModifier(sheet.abilityScores.dex);
}

/**
 * Calcula CD de Salvaguarda de Magia (`8 + prof + mod`) e Bônus de Ataque Mágico (`prof + mod`).
 */
export function calculateSpellcastingStats(
  sheet: CharacterSheetData,
): { saveDc: number; attackBonus: number; ability: AbilityKey } | null {
  const ability = sheet.spellcasting.ability;
  if (!ability) {
    return null;
  }
  const mod = getAbilityModifier(sheet.abilityScores[ability]);
  const prof = getProficiencyBonus(sheet.level);
  return {
    ability,
    saveDc: 8 + prof + mod,
    attackBonus: prof + mod,
  };
}

/**
 * Conta quantos itens mágicos estão atualmente sintonizados (`Attunement`).
 */
export function countAttunedItems(sheet: CharacterSheetData): number {
  return sheet.inventory.filter((item) => item.attuned === true).length;
}

/**
 * Retorna um estado limpo de Economia de Ação para início de novo turno.
 */
export function createFreshActionEconomy(): ActionEconomyState {
  return {
    actionUsed: false,
    bonusActionUsed: false,
    reactionUsed: false,
    nickUsed: false,
  };
}

/**
 * Aplica Descanso Longo completo na ficha completa D&D 5.5e (2024):
 * recupera 100% dos PV, 100% dos Dados de Vida, todos os espaços de magia,
 * zera PV Temporários, reseta Death Saves e Economia de Ação, e reduz Exaustão em 1.
 */
export function applyFullLongRestToSheet(
  sheet: CharacterSheetData,
): CharacterSheetData {
  const coreRested = applyLongRest({
    hpCurrent: sheet.hpCurrent,
    hpMax: sheet.hpMax,
    hpTemp: sheet.hpTemp,
    hitDiceRemaining: sheet.hitDiceRemaining,
    hitDiceMax: sheet.hitDiceMax,
    exhaustion: sheet.exhaustion,
  });

  const restoredSlots: Partial<Record<SpellCircle, SpellSlotPool>> = {};
  for (const [circleKey, pool] of Object.entries(sheet.spellcasting.slots)) {
    if (pool) {
      const circle = Number(circleKey) as SpellCircle;
      restoredSlots[circle] = { used: 0, max: pool.max };
    }
  }

  return {
    ...sheet,
    hpCurrent: coreRested.hpCurrent,
    hpMax: coreRested.hpMax,
    hpTemp: coreRested.hpTemp,
    hitDiceRemaining: coreRested.hitDiceRemaining,
    exhaustion: coreRested.exhaustion,
    deathSaves: { successes: 0, failures: 0 },
    actionEconomy: createFreshActionEconomy(),
    spellcasting: {
      ...sheet.spellcasting,
      slots: restoredSlots,
    },
  };
}

/**
 * Cria uma ficha base D&D 5.5e válida para novos personagens.
 */
export function createBlankCharacterSheet(
  overrides: Partial<CharacterSheetData> = {},
): CharacterSheetData {
  const base: CharacterSheetData = {
    name: "Novo Aventureiro",
    ancestry: "Humano",
    background: "Soldado",
    classKey: "fighter",
    className: "Guerreiro",
    subclass: "",
    level: 1,
    xp: 0,
    armorClass: 16,
    speedFeet: 30,
    hpCurrent: 12,
    hpMax: 12,
    hpTemp: 0,
    hitDiceRemaining: 1,
    hitDiceMax: 1,
    hitDieSides: 10,
    deathSaves: { successes: 0, failures: 0 },
    exhaustion: 0,
    heroicInspiration: true,
    isConcentrating: false,
    abilityScores: {
      str: 16,
      dex: 14,
      con: 14,
      int: 10,
      wis: 12,
      cha: 10,
    },
    savingThrows: {
      str: "proficient",
      con: "proficient",
    },
    skills: {
      athletics: "proficient",
      perception: "proficient",
    },
    favoriteSkills: ["athletics", "perception"],
    weapons: [
      {
        id: "starter-longsword",
        name: "Espada Longa",
        category: "sword",
        ability: "str",
        proficient: true,
        magicBonus: 0,
        damageFormula: "1d8[slashing]",
        rangeFeet: 5,
        weaponMastery: "Sap",
      },
    ],
    weaponMasteries: ["Sap"],
    spellcasting: {
      ability: null,
      slots: {},
      spells: [],
    },
    inventory: [
      {
        id: "starter-pack",
        name: "Kit de Explorador",
        quantity: 1,
        equipped: true,
      },
    ],
    coins: { cp: 0, sp: 0, ep: 0, gp: 15, pp: 0 },
    features: [
      {
        id: "feat-second-wind",
        name: "Second Wind",
        originPtBr: "Guerreiro 1",
        summaryPtBr:
          "Usa Ação Bônus para recuperar 1d10 + nível de Guerreiro em Pontos de Vida.",
      },
    ],
    actionEconomy: createFreshActionEconomy(),
  };

  return {
    ...base,
    ...overrides,
  };
}

const VALID_CLASS_KEYS = new Set<CharacterClassKey>([
  "fighter",
  "wizard",
  "rogue",
  "cleric",
  "paladin",
  "ranger",
  "barbarian",
  "bard",
  "druid",
  "monk",
  "sorcerer",
  "warlock",
  "other",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/**
 * Serializa uma ficha `CharacterSheetData` para JSON formatado com versão de envelope.
 */
export function serializeCharacterSheetToJson(sheet: CharacterSheetData): string {
  return JSON.stringify(
    {
      schemaVersion: "tabletop-vtt-5.5e-v1",
      exportedAt: new Date().toISOString(),
      sheet,
    },
    null,
    2,
  );
}

/**
 * Valida e importa uma ficha `CharacterSheetData` a partir de JSON (envelope ou objeto direto).
 */
export function parseCharacterSheetFromJson(jsonText: string): CharacterSheetData {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new CharacterImportError(
      "O arquivo ou texto informado não é um JSON válido.",
    );
  }

  if (!isRecord(raw)) {
    throw new CharacterImportError(
      "Formato inválido: esperado um objeto JSON de personagem.",
    );
  }

  const candidate = isRecord(raw.sheet) ? raw.sheet : raw;

  if (
    typeof candidate.name !== "string" ||
    candidate.name.trim().length === 0
  ) {
    throw new CharacterImportError(
      "Ficha inválida: o campo obrigatório 'name' está ausente ou vazio.",
    );
  }

  if (!isRecord(candidate.abilityScores)) {
    throw new CharacterImportError(
      "Ficha inválida: o objeto 'abilityScores' é obrigatório.",
    );
  }

  const abilityScores = {} as Record<AbilityKey, number>;
  for (const key of ABILITY_KEYS) {
    const score = candidate.abilityScores[key];
    if (typeof score !== "number" || !Number.isFinite(score)) {
      throw new CharacterImportError(
        `Ficha inválida: atributo '${key}' ausente ou não numérico.`,
      );
    }
    abilityScores[key] = clampInt(score, 1, 30, 10);
  }

  const fallback = createBlankCharacterSheet();
  const level = clampInt(candidate.level, 1, 20, fallback.level);
  const hpMax = Math.max(1, clampInt(candidate.hpMax, 1, 9999, fallback.hpMax));
  const hpCurrent = clampInt(candidate.hpCurrent, 0, hpMax, hpMax);
  const hpTemp = Math.max(0, clampInt(candidate.hpTemp, 0, 9999, 0));
  const exhaustion = clampInt(
    candidate.exhaustion,
    0,
    6,
    0,
  ) as ExhaustionLevel;

  const rawClassKey = candidate.classKey;
  const classKey: CharacterClassKey =
    typeof rawClassKey === "string" &&
    VALID_CLASS_KEYS.has(rawClassKey as CharacterClassKey)
      ? (rawClassKey as CharacterClassKey)
      : "other";

  // Respeita o limite máximo de 3 itens sintonizados na importação
  let attunedCount = 0;
  const inventory = Array.isArray(candidate.inventory)
    ? (candidate.inventory as CharacterSheetData["inventory"]).map((item) => {
        if (item.attuned) {
          if (attunedCount < MAX_ATTUNED_ITEMS) {
            attunedCount += 1;
            return { ...item, attuned: true };
          }
          return { ...item, attuned: false };
        }
        return item;
      })
    : fallback.inventory;

  return {
    ...fallback,
    ...(candidate as Partial<CharacterSheetData>),
    name: candidate.name.trim(),
    classKey,
    level,
    hpMax,
    hpCurrent,
    hpTemp,
    exhaustion,
    abilityScores,
    inventory,
    actionEconomy: isRecord(candidate.actionEconomy)
      ? {
          actionUsed: Boolean(candidate.actionEconomy.actionUsed),
          bonusActionUsed: Boolean(candidate.actionEconomy.bonusActionUsed),
          reactionUsed: Boolean(candidate.actionEconomy.reactionUsed),
          nickUsed: Boolean(candidate.actionEconomy.nickUsed),
        }
      : createFreshActionEconomy(),
  };
}
