import { describe, expect, it } from "vitest";
import type { RandomNumberGenerator } from "@/types/vtt";
import { formatDistance } from "./units";
import { dnd55eAdapter } from "./adapter";
import {
  ABILITIES_PT_BR,
  ABILITY_KEYS,
  SKILLS_PT_BR,
  SKILL_KEYS,
  WEAPON_MASTERIES,
  applyDamage,
  applyHealing,
  applyLongRest,
  applyShortRest,
  applyTempHp,
  calculateConcentrationDc,
  calculateGrazeDamage,
  calculateSkillBonus,
  calculateToppleSaveDc,
  getAbilityModifier,
  getEffectiveSpeedFeet,
  getProficiencyBonus,
  performD20Test,
  resolveRollMode,
} from "./dnd55e";

function fixedD20Rng(faces: readonly number[]): RandomNumberGenerator {
  let idx = 0;
  return () => {
    const face = faces[idx];
    if (face === undefined) {
      throw new Error(`d20 RNG esgotado no índice ${idx}`);
    }
    idx += 1;
    return (face - 0.5) / 20;
  };
}

describe("src/engine/dnd55e", () => {
  describe("Atributos e Bônus de Proficiência", () => {
    it("expõe os 6 atributos com nomes e siglas oficiais em PT-BR", () => {
      expect(ABILITY_KEYS).toEqual(["str", "dex", "con", "int", "wis", "cha"]);
      expect(ABILITIES_PT_BR.str).toEqual({
        key: "str",
        name: "Força",
        abbr: "FOR",
      });
      expect(ABILITIES_PT_BR.dex.abbr).toBe("DES");
      expect(ABILITIES_PT_BR.con.abbr).toBe("CON");
      expect(ABILITIES_PT_BR.int.abbr).toBe("INT");
      expect(ABILITIES_PT_BR.wis.abbr).toBe("SAB");
      expect(ABILITIES_PT_BR.cha.abbr).toBe("CAR");
    });

    it("calcula modificadores de atributo corretamente para valores pares, ímpares e baixos", () => {
      expect(getAbilityModifier(1)).toBe(-5);
      expect(getAbilityModifier(8)).toBe(-1);
      expect(getAbilityModifier(9)).toBe(-1);
      expect(getAbilityModifier(10)).toBe(0);
      expect(getAbilityModifier(11)).toBe(0);
      expect(getAbilityModifier(15)).toBe(2);
      expect(getAbilityModifier(18)).toBe(4);
      expect(getAbilityModifier(20)).toBe(5);
      expect(getAbilityModifier(30)).toBe(10);
    });

    it("calcula o Bônus de Proficiência nos níveis 1 a 20 e rejeita níveis fora da faixa", () => {
      expect(getProficiencyBonus(1)).toBe(2);
      expect(getProficiencyBonus(4)).toBe(2);
      expect(getProficiencyBonus(5)).toBe(3);
      expect(getProficiencyBonus(8)).toBe(3);
      expect(getProficiencyBonus(9)).toBe(4);
      expect(getProficiencyBonus(12)).toBe(4);
      expect(getProficiencyBonus(13)).toBe(5);
      expect(getProficiencyBonus(16)).toBe(5);
      expect(getProficiencyBonus(17)).toBe(6);
      expect(getProficiencyBonus(20)).toBe(6);

      expect(() => getProficiencyBonus(0)).toThrow(RangeError);
      expect(() => getProficiencyBonus(21)).toThrow(RangeError);
      expect(() => getProficiencyBonus(2.5)).toThrow(RangeError);
    });
  });

  describe("Catálogo das 18 Perícias em PT-BR", () => {
    it("contém exatamente as 18 perícias mapeadas ao AbilityKey padrão", () => {
      expect(SKILL_KEYS).toHaveLength(18);
      expect(SKILLS_PT_BR.athletics).toEqual({
        key: "athletics",
        name: "Atletismo",
        ability: "str",
      });
      expect(SKILLS_PT_BR.stealth).toEqual({
        key: "stealth",
        name: "Furtividade",
        ability: "dex",
      });
      expect(SKILLS_PT_BR.perception).toEqual({
        key: "perception",
        name: "Percepção",
        ability: "wis",
      });
      expect(SKILLS_PT_BR.persuasion).toEqual({
        key: "persuasion",
        name: "Persuasão",
        ability: "cha",
      });
    });

    it("calcula bônus de perícia para Sem Proficiência, Meio-Proficiente, Proficiente e Expertise", () => {
      const scores = {
        str: 16, // +3
        dex: 18, // +4
        con: 14, // +2
        int: 10, // 0
        wis: 12, // +1
        cha: 8, // -1
      } as const;

      // Nível 5 -> Bônus de Proficiência +3
      expect(
        calculateSkillBonus({
          skill: "stealth",
          abilityScores: scores,
          level: 5,
          rank: "none",
        }),
      ).toBe(4);

      expect(
        calculateSkillBonus({
          skill: "stealth",
          abilityScores: scores,
          level: 5,
          rank: "half",
        }),
      ).toBe(5); // +4 DES + floor(3/2)=1

      expect(
        calculateSkillBonus({
          skill: "stealth",
          abilityScores: scores,
          level: 5,
          rank: "proficient",
        }),
      ).toBe(7); // +4 DES + 3

      expect(
        calculateSkillBonus({
          skill: "stealth",
          abilityScores: scores,
          level: 5,
          rank: "expertise",
        }),
      ).toBe(10); // +4 DES + 6

      // Suporta teste de perícia com atributo alternativo (ex.: Intimidação com Força)
      expect(
        calculateSkillBonus({
          skill: "intimidation",
          abilityScores: scores,
          level: 5,
          rank: "proficient",
          abilityOverride: "str",
        }),
      ).toBe(6); // +3 FOR + 3 prof
    });
  });

  describe("performD20Test & Exaustão 5.5e", () => {
    it("cancela mutuamente múltiplas fontes de vantagem contra 1 desvantagem", () => {
      expect(resolveRollMode({ advantageCount: 2, disadvantageCount: 1 })).toBe(
        "normal",
      );
      expect(resolveRollMode({ advantageCount: 1, disadvantageCount: 3 })).toBe(
        "normal",
      );
      expect(resolveRollMode({ advantageCount: 1, disadvantageCount: 0 })).toBe(
        "advantage",
      );
      expect(resolveRollMode({ advantageCount: 0, disadvantageCount: 2 })).toBe(
        "disadvantage",
      );
    });

    it("aplica -2 * exaustão em D20 Tests e cancela vantagem/desvantagem para 1d20 normal", () => {
      const result = performD20Test({
        kind: "saving_throw",
        abilityModifier: 3,
        proficiencyBonus: 2,
        flatBonus: 1,
        advantageSources: ["Heroic Aura", "Help"],
        disadvantageSources: ["Restrained"],
        exhaustion: 3, // -6
        target: 14,
        rng: fixedD20Rng([14]),
      });

      expect(result.rollMode).toBe("normal");
      expect(result.exhaustionPenalty).toBe(-6);
      expect(result.isDeadByExhaustion).toBe(false);
      // Modificador líquido: +3 +2 +1 -6 = 0 -> 14 + 0 = 14 >= CD 14
      expect(result.total).toBe(14);
      expect(result.succeeded).toBe(true);
    });

    it("sinaliza morte imediata em Exaustão nível 6 (-12 no D20 Test)", () => {
      const result = performD20Test({
        kind: "ability_check",
        abilityModifier: 4,
        exhaustion: 6,
        rng: fixedD20Rng([15]),
      });

      expect(result.exhaustionPenalty).toBe(-12);
      expect(result.total).toBe(15 + 4 - 12);
      expect(result.isDeadByExhaustion).toBe(true);
    });

    it("trata 20 e 1 naturais como acerto/erro automáticos APENAS em jogadas de ataque", () => {
      // Ataque com 1 natural + bônus enorme ainda erra CA baixa
      const nat1Attack = performD20Test({
        kind: "attack",
        abilityModifier: 10,
        proficiencyBonus: 6,
        target: 10,
        rng: fixedD20Rng([1]),
      });
      expect(nat1Attack.total).toBe(17);
      expect(nat1Attack.isCriticalFailure).toBe(true);
      expect(nat1Attack.succeeded).toBe(false);

      // Salvaguarda com 1 natural que atinge a CD ainda passa na regra 2024
      const nat1Save = performD20Test({
        kind: "saving_throw",
        abilityModifier: 8,
        proficiencyBonus: 4,
        target: 10,
        rng: fixedD20Rng([1]),
      });
      expect(nat1Save.total).toBe(13);
      expect(nat1Save.succeeded).toBe(true);

      // Ataque com 20 natural acerta mesmo contra CA impossível
      const nat20Attack = performD20Test({
        kind: "attack",
        abilityModifier: -1,
        target: 30,
        rng: fixedD20Rng([20]),
      });
      expect(nat20Attack.isCriticalSuccess).toBe(true);
      expect(nat20Attack.succeeded).toBe(true);
    });
  });

  describe("Deslocamento Efetivo (`getEffectiveSpeedFeet`)", () => {
    it("reduz -5 ft por nível de Exaustão, zera no nível 6 e integra com formatDistance", () => {
      expect(getEffectiveSpeedFeet(30, 0)).toBe(30);
      expect(getEffectiveSpeedFeet(30, 2)).toBe(20);
      expect(formatDistance(getEffectiveSpeedFeet(30, 2), "m")).toBe("6 m");
      expect(getEffectiveSpeedFeet(25, 5)).toBe(0);
      expect(getEffectiveSpeedFeet(20, 5)).toBe(0); // nunca negativo
      expect(getEffectiveSpeedFeet(60, 6)).toBe(0); // morto no nível 6
    });

    it("aplica redução de Slowed (-10 ft) e zera deslocamento em condições imobilizantes", () => {
      expect(
        getEffectiveSpeedFeet(30, 0, 0, [{ key: "Slowed", remainingRounds: 1 }]),
      ).toBe(20);
      expect(
        getEffectiveSpeedFeet(30, 1, 0, [{ key: "Slowed", remainingRounds: 1 }]),
      ).toBe(15);
      expect(
        getEffectiveSpeedFeet(30, 0, 0, [{ key: "Grappled", remainingRounds: null }]),
      ).toBe(0);
      expect(
        getEffectiveSpeedFeet(30, 0, 0, [{ key: "Restrained", remainingRounds: null }]),
      ).toBe(0);
    });
  });

  describe("Pontos de Vida, PV Temporários e Concentração Automática", () => {
    it("nunca acumula PV Temporários (mantém o maior valor)", () => {
      expect(applyTempHp(0, 8)).toBe(8);
      expect(applyTempHp(10, 6)).toBe(10);
      expect(applyTempHp(6, 12)).toBe(12);
    });

    it("absorve dano nos PV Temporários primeiro sem deixar PV negativos", () => {
      const partial = applyDamage(
        { hpCurrent: 28, hpMax: 35, hpTemp: 10 },
        7,
      );
      expect(partial.hpTemp).toBe(3);
      expect(partial.hpCurrent).toBe(28);
      expect(partial.concentrationSaveRequired).toBe(false);
      expect(partial.concentrationDc).toBeNull();

      const overflow = applyDamage(
        { hpCurrent: 12, hpMax: 35, hpTemp: 5 },
        30,
      );
      expect(overflow.hpTemp).toBe(0);
      expect(overflow.hpCurrent).toBe(0);
      expect(overflow.droppedToZeroHp).toBe(true);
    });

    it("calcula CD de Concentração automática com piso 10 e teto 30 (edição 2024)", () => {
      expect(calculateConcentrationDc(4)).toBe(10);
      expect(calculateConcentrationDc(21)).toBe(10);
      expect(calculateConcentrationDc(22)).toBe(11);
      expect(calculateConcentrationDc(45)).toBe(22);
      expect(calculateConcentrationDc(60)).toBe(30);
      expect(calculateConcentrationDc(95)).toBe(30);

      const concHit = applyDamage(
        { hpCurrent: 40, hpMax: 40, hpTemp: 5 },
        26,
        { isConcentrating: true },
      );
      expect(concHit.hpTemp).toBe(0);
      expect(concHit.hpCurrent).toBe(19);
      expect(concHit.concentrationSaveRequired).toBe(true);
      expect(concHit.concentrationDc).toBe(13);

      // Dano totalmente absorvido por PV Temporários ainda exige Concentração se damage > 0
      const absorbedConc = applyDamage(
        { hpCurrent: 30, hpMax: 30, hpTemp: 15 },
        10,
        { isConcentrating: true },
      );
      expect(absorbedConc.hpCurrent).toBe(30);
      expect(absorbedConc.hpTemp).toBe(5);
      expect(absorbedConc.concentrationSaveRequired).toBe(true);
      expect(absorbedConc.concentrationDc).toBe(10);

      // Dano 0 não exige teste de Concentração
      const zeroHit = applyDamage(
        { hpCurrent: 40, hpMax: 40, hpTemp: 0 },
        0,
        { isConcentrating: true },
      );
      expect(zeroHit.concentrationSaveRequired).toBe(false);
      expect(zeroHit.concentrationDc).toBeNull();

      // Rejeita entradas negativas
      expect(() =>
        applyDamage({ hpCurrent: 10, hpMax: 10, hpTemp: 0 }, -1),
      ).toThrow(RangeError);
      expect(() =>
        applyHealing({ hpCurrent: 10, hpMax: 10, hpTemp: 0 }, -5),
      ).toThrow(RangeError);
      expect(() => applyTempHp(0, -3)).toThrow(RangeError);
    });

    it("aplica cura limitada ao hpMax preservando PV Temporários", () => {
      const healed = applyHealing({ hpCurrent: 18, hpMax: 25, hpTemp: 4 }, 15);
      expect(healed).toEqual({ hpCurrent: 25, hpMax: 25, hpTemp: 4 });
    });
  });

  describe("Weapon Mastery (catálogo e helpers 5.5e)", () => {
    it("documenta todas as 8 propriedades em Inglês com resumo mecânico em PT-BR e distâncias em ft", () => {
      expect(Object.keys(WEAPON_MASTERIES)).toHaveLength(8);
      expect(WEAPON_MASTERIES.Push.name).toBe("Push");
      expect(WEAPON_MASTERIES.Push.pushDistanceFeet).toBe(10);
      expect(WEAPON_MASTERIES.Slow.speedReductionFeet).toBe(10);
      expect(WEAPON_MASTERIES.Nick.summaryPtBr.length).toBeGreaterThan(10);
      expect(WEAPON_MASTERIES.Vex.summaryPtBr.length).toBeGreaterThan(10);
    });

    it("calcula dano de Graze e CD de Topple corretamente", () => {
      expect(calculateGrazeDamage(4)).toBe(4);
      expect(calculateGrazeDamage(0)).toBe(0);
      expect(calculateGrazeDamage(-2)).toBe(0);
      expect(calculateToppleSaveDc(3, 4)).toBe(15); // 8 + 3 + 4
    });
  });

  describe("Descanso Curto e Descanso Longo (regras 2024)", () => {
    it("aplica Descanso Curto gastando Dados de Vida (mínimo 1 PV por dado na regra 2024)", () => {
      const rested = applyShortRest(
        {
          hpCurrent: 10,
          hpMax: 28,
          hpTemp: 3,
          hitDiceRemaining: 4,
          hitDiceMax: 4,
          exhaustion: 1,
        },
        {
          diceToSpend: 2,
          hitDieSides: 8,
          conModifier: -3, // Mesmo com CON negativo, cada dado cura no mínimo 1 PV
          rng: () => 0.01, // Rola 1 em cada d8
        },
      );

      expect(rested.hitDiceRemaining).toBe(2);
      expect(rested.hpCurrent).toBe(12);
      expect(rested.hpTemp).toBe(3);
      expect(rested.exhaustion).toBe(1);
    });

    it("aplica Descanso Longo 2024 recuperando TODOS os PV, TODOS os Dados de Vida e -1 Exaustão", () => {
      const rested = applyLongRest({
        hpCurrent: 7,
        hpMax: 44,
        hpTemp: 8,
        hitDiceRemaining: 1,
        hitDiceMax: 6,
        exhaustion: 3,
      });

      expect(rested).toEqual({
        hpCurrent: 44,
        hpMax: 44,
        hpTemp: 0,
        hitDiceRemaining: 6,
        hitDiceMax: 6,
        exhaustion: 2,
      });

      const alreadyFresh = applyLongRest({
        hpCurrent: 44,
        hpMax: 44,
        hpTemp: 0,
        hitDiceRemaining: 6,
        hitDiceMax: 6,
        exhaustion: 0,
      });
      expect(alreadyFresh.exhaustion).toBe(0);
    });
  });

  describe("RuleSystemAdapter (`dnd55eAdapter`)", () => {
    it("implementa o contrato agnóstico de sistema d20 delegando para o motor 5.5e", () => {
      expect(dnd55eAdapter.id).toBe("dnd-5.5e-2024");
      expect(dnd55eAdapter.getAbilityModifier(16)).toBe(3);
      expect(dnd55eAdapter.getProficiencyBonus(9)).toBe(4);
      expect(dnd55eAdapter.getEffectiveSpeedFeet(30, 1)).toBe(25);
      expect(dnd55eAdapter.applyTempHp(5, 9)).toBe(9);
    });
  });
});
