import type { AbilityKey, MonsterStatBlock } from "@/types";
import { ABILITY_KEYS } from "./dnd55e";

export class BestiaryImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BestiaryImportError";
  }
}

/**
 * 5 Blocos de Estatísticas compatíveis com SRD 5.2 / D&D 5.5e prontos para uso no Escudo do Mestre.
 */
export const SRD_BESTIARY_PRESETS: readonly MonsterStatBlock[] = [
  {
    id: "srd-goblin-warrior",
    name: "Goblin Guerreiro",
    sizeFeet: 5,
    creatureTypePtBr: "Fada / Goblinóide Pequeno",
    challengeRating: "1/4",
    armorClass: 15,
    hpMax: 10,
    speedFeet: 30,
    abilityScores: {
      str: 8,
      dex: 15,
      con: 10,
      int: 10,
      wis: 8,
      cha: 8,
    },
    color: "#16a34a",
    attacks: [
      {
        id: "gob-scimitar",
        name: "Cimitarra",
        attackBonus: 4,
        reachOrRangeFeet: 5,
        damageFormula: "1d6[slashing] + 2",
        summaryPtBr: "Ataque corpo a corpo ágil.",
      },
      {
        id: "gob-shortbow",
        name: "Arco Curto",
        attackBonus: 4,
        reachOrRangeFeet: 80,
        damageFormula: "1d6[piercing] + 2",
        summaryPtBr: "Disparo furtivo à distância.",
      },
    ],
    traitsPtBr: [
      "Nimble Escape: Pode executar Desengajar ou Esconder-se como Ação Bônus em cada turno.",
    ],
  },
  {
    id: "srd-skeleton",
    name: "Esqueleto",
    sizeFeet: 5,
    creatureTypePtBr: "Morto-Vivo Médio",
    challengeRating: "1/4",
    armorClass: 14,
    hpMax: 13,
    speedFeet: 30,
    abilityScores: {
      str: 10,
      dex: 14,
      con: 15,
      int: 6,
      wis: 8,
      cha: 5,
    },
    color: "#94a3b8",
    attacks: [
      {
        id: "skel-shortsword",
        name: "Espada Curta Oxidada",
        attackBonus: 4,
        reachOrRangeFeet: 5,
        damageFormula: "1d6[piercing] + 2",
      },
      {
        id: "skel-shortbow",
        name: "Arco Curto",
        attackBonus: 4,
        reachOrRangeFeet: 80,
        damageFormula: "1d6[piercing] + 2",
      },
    ],
    traitsPtBr: [
      "Vulnerabilidade a dano Contundente (Bludgeoning).",
      "Imune a Veneno e Exaustão.",
    ],
  },
  {
    id: "srd-ogre",
    name: "Ogro Brutamontes",
    sizeFeet: 10,
    creatureTypePtBr: "Gigante Grande",
    challengeRating: "2",
    armorClass: 11,
    hpMax: 59,
    speedFeet: 40,
    abilityScores: {
      str: 19,
      dex: 8,
      con: 16,
      int: 5,
      wis: 7,
      cha: 7,
    },
    color: "#ea580c",
    attacks: [
      {
        id: "ogre-greatclub",
        name: "Clava Grande",
        attackBonus: 6,
        reachOrRangeFeet: 5,
        damageFormula: "2d8[bludgeoning] + 4",
        summaryPtBr: "Golpe esmagador de duas mãos.",
      },
      {
        id: "ogre-javelin",
        name: "Azagaia Pesada",
        attackBonus: 6,
        reachOrRangeFeet: 30,
        damageFormula: "2d6[piercing] + 4",
      },
    ],
    traitsPtBr: ["Visão no Escuro 60 ft."],
  },
  {
    id: "srd-cult-fanatic",
    name: "Cultista Fanático",
    sizeFeet: 5,
    creatureTypePtBr: "Humanoide Médio",
    challengeRating: "2",
    armorClass: 13,
    hpMax: 33,
    speedFeet: 30,
    abilityScores: {
      str: 11,
      dex: 14,
      con: 12,
      int: 10,
      wis: 14,
      cha: 13,
    },
    color: "#9333ea",
    attacks: [
      {
        id: "cult-dagger",
        name: "Pacto da Adaga",
        attackBonus: 4,
        reachOrRangeFeet: 5,
        damageFormula: "1d4[piercing] + 1d6[necrotic] + 2",
        summaryPtBr: "Lâmina ritual canalizando energia necrótica.",
      },
      {
        id: "cult-inflict",
        name: "Raio Profano",
        attackBonus: 4,
        reachOrRangeFeet: 60,
        damageFormula: "3d8[necrotic]",
      },
    ],
    traitsPtBr: [
      "Dark Devotion: Vantagem em salvaguardas contra ser Enfeitiçado (Charmed) ou Amedrontado (Frightened).",
      "Concentração: costuma manter Escudo da Fé ou Imobilizar Pessoa (CD 12 SAB).",
    ],
  },
  {
    id: "srd-young-red-dragon",
    name: "Dragão Vermelho Jovem",
    sizeFeet: 10,
    creatureTypePtBr: "Dragão Grande",
    challengeRating: "10",
    armorClass: 18,
    hpMax: 178,
    speedFeet: 40,
    abilityScores: {
      str: 23,
      dex: 10,
      con: 21,
      int: 14,
      wis: 11,
      cha: 19,
    },
    color: "#dc2626",
    attacks: [
      {
        id: "drg-bite",
        name: "Mordida Ígnea",
        attackBonus: 10,
        reachOrRangeFeet: 10,
        damageFormula: "2d10[piercing] + 1d6[fire] + 6",
        summaryPtBr: "Multiataque: 1 Mordida e 2 Garras.",
      },
      {
        id: "drg-claw",
        name: "Garra",
        attackBonus: 10,
        reachOrRangeFeet: 5,
        damageFormula: "2d6[slashing] + 6",
      },
      {
        id: "drg-breath",
        name: "Sopro de Fogo (Recarga 5–6)",
        attackBonus: 10,
        reachOrRangeFeet: 30,
        damageFormula: "16d6[fire]",
        summaryPtBr:
          "Cone de 30 ft; Salvaguarda de DES CD 17 para metade do dano.",
      },
    ],
    traitsPtBr: [
      "Imunidade total a dano de Fogo.",
      "Deslocamento de Voo 80 ft e Escalada 40 ft; Perceber às Cegas 30 ft.",
    ],
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Serializa uma lista de monstros do Bestiário para JSON formatado.
 */
export function serializeBestiaryToJson(
  monsters: readonly MonsterStatBlock[],
): string {
  return JSON.stringify(
    {
      schemaVersion: "tabletop-vtt-bestiary-v1",
      exportedAt: new Date().toISOString(),
      monsters,
    },
    null,
    2,
  );
}

/**
 * Valida e importa um array de `MonsterStatBlock` a partir de JSON.
 */
export function parseBestiaryFromJson(jsonText: string): MonsterStatBlock[] {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    throw new BestiaryImportError("O conteúdo informado não é um JSON válido.");
  }

  const listRaw = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.monsters)
      ? raw.monsters
      : null;

  if (!listRaw || listRaw.length === 0) {
    throw new BestiaryImportError(
      "JSON inválido: esperado um array não vazio de monstros ('monsters').",
    );
  }

  return listRaw.map((entry, idx) => {
    if (!isRecord(entry) || typeof entry.name !== "string" || !entry.name.trim()) {
      throw new BestiaryImportError(
        `Monstro na posição ${idx + 1} sem campo 'name' válido.`,
      );
    }

    const rawScores = isRecord(entry.abilityScores) ? entry.abilityScores : {};
    const abilityScores = {} as Record<AbilityKey, number>;
    for (const key of ABILITY_KEYS) {
      const val = rawScores[key];
      abilityScores[key] =
        typeof val === "number" && Number.isFinite(val)
          ? Math.min(30, Math.max(1, Math.trunc(val)))
          : 10;
    }

    const rawSize = typeof entry.sizeFeet === "number" ? entry.sizeFeet : 5;
    const sizeFeet: 5 | 10 | 15 | 20 =
      rawSize <= 5 ? 5 : rawSize <= 10 ? 10 : rawSize <= 15 ? 15 : 20;

    const attacks = Array.isArray(entry.attacks)
      ? entry.attacks
          .filter(isRecord)
          .map((atk, aIdx) => ({
            id:
              typeof atk.id === "string"
                ? atk.id
                : `atk-${idx}-${aIdx}-${Date.now()}`,
            name: typeof atk.name === "string" ? atk.name : "Ataque",
            attackBonus:
              typeof atk.attackBonus === "number" ? atk.attackBonus : 4,
            reachOrRangeFeet:
              typeof atk.reachOrRangeFeet === "number"
                ? atk.reachOrRangeFeet
                : 5,
            damageFormula:
              typeof atk.damageFormula === "string"
                ? atk.damageFormula
                : "1d6[bludgeoning]",
            ...(typeof atk.summaryPtBr === "string"
              ? { summaryPtBr: atk.summaryPtBr }
              : {}),
          }))
      : [];

    return {
      id:
        typeof entry.id === "string" && entry.id.trim()
          ? entry.id
          : `custom-mon-${idx}-${Date.now()}`,
      name: entry.name.trim(),
      sizeFeet,
      creatureTypePtBr:
        typeof entry.creatureTypePtBr === "string"
          ? entry.creatureTypePtBr
          : "Criatura Média",
      challengeRating:
        typeof entry.challengeRating === "string"
          ? entry.challengeRating
          : "1",
      armorClass:
        typeof entry.armorClass === "number"
          ? Math.max(1, Math.trunc(entry.armorClass))
          : 12,
      hpMax:
        typeof entry.hpMax === "number"
          ? Math.max(1, Math.trunc(entry.hpMax))
          : 15,
      speedFeet:
        typeof entry.speedFeet === "number"
          ? Math.max(0, Math.trunc(entry.speedFeet))
          : 30,
      abilityScores,
      color: typeof entry.color === "string" ? entry.color : "#ef4444",
      attacks,
      traitsPtBr: Array.isArray(entry.traitsPtBr)
        ? entry.traitsPtBr.filter((t): t is string => typeof t === "string")
        : [],
    };
  });
}
