import { describe, expect, it } from "vitest";
import type { RandomNumberGenerator } from "@/types/vtt";
import {
  DiceExpressionError,
  parseDiceExpression,
  rerollDie,
  rollCriticalDamage,
  rollDice,
} from "./dice";

/**
 * Cria um RNG determinístico a partir de uma sequência de valores em [0, 1).
 * Para um dado de `S` faces, `(face - 0.5) / S` produz exatamente `face`.
 */
function sequenceRngFromFaces(
  pairs: ReadonlyArray<{ face: number; sides: number }>,
): RandomNumberGenerator {
  let cursor = 0;
  return () => {
    const item = pairs[cursor];
    if (!item) {
      throw new Error(`RNG esgotado no índice ${cursor}`);
    }
    cursor += 1;
    return (item.face - 0.5) / item.sides;
  };
}

describe("src/engine/dice", () => {
  describe("parseDiceExpression", () => {
    it("normaliza fórmulas simples, implícitas (`d20`), subtrações e múltiplos grupos", () => {
      const simple = parseDiceExpression("  d20 + 5 ");
      expect(simple.normalized).toBe("1d20 + 5");
      expect(simple.modifier).toBe(5);
      expect(simple.groups).toHaveLength(1);
      expect(simple.groups[0]).toEqual({
        sign: 1,
        count: 1,
        sides: 20,
      });

      const complex = parseDiceExpression("2D6 - 1d4 + 5 - 2");
      expect(complex.normalized).toBe("2d6 - 1d4 + 3");
      expect(complex.modifier).toBe(3);
      expect(complex.groups).toHaveLength(2);
    });

    it("suporta keep highest (`kh`), keep lowest (`kl`) e rótulos de dano `[tipo]`", () => {
      const adv = parseDiceExpression("2d20KH1+7");
      expect(adv.normalized).toBe("2d20kh1 + 7");
      expect(adv.groups[0]?.keep).toEqual({ mode: "kh", count: 1 });

      const labeled = parseDiceExpression("1d8[slashing] + 2d6[fire] + 4");
      expect(labeled.normalized).toBe("1d8[slashing] + 2d6[fire] + 4");
      expect(labeled.groups[0]?.label).toBe("slashing");
      expect(labeled.groups[1]?.label).toBe("fire");
      expect(labeled.modifier).toBe(4);
    });

    it("lança DiceExpressionError para expressões vazias ou inválidas", () => {
      expect(() => parseDiceExpression("")).toThrow(DiceExpressionError);
      expect(() => parseDiceExpression("   ")).toThrow(DiceExpressionError);
      expect(() => parseDiceExpression("abc")).toThrow(DiceExpressionError);
      expect(() => parseDiceExpression("0d6")).toThrow(DiceExpressionError);
      expect(() => parseDiceExpression("2d0")).toThrow(DiceExpressionError);
      expect(() => parseDiceExpression("2d6kh0")).toThrow(DiceExpressionError);
      expect(() => parseDiceExpression("2d6kh3")).toThrow(DiceExpressionError);
      expect(() => parseDiceExpression("1d8[]")).toThrow(DiceExpressionError);
      expect(() => parseDiceExpression("1d20 + ")).toThrow(DiceExpressionError);
      expect(() => parseDiceExpression("1d20 2d6")).toThrow(DiceExpressionError);
    });
  });

  describe("rollDice", () => {
    it("avalia `1d20 + 5` identificando crítico natural 20 (`isMax` e `isCriticalSuccess`)", () => {
      const rng = sequenceRngFromFaces([{ face: 20, sides: 20 }]);
      const result = rollDice("1d20 + 5", rng);

      expect(result.expression).toBe("1d20 + 5");
      expect(result.modifier).toBe(5);
      expect(result.total).toBe(25);
      expect(result.isCriticalSuccess).toBe(true);
      expect(result.isCriticalFailure).toBe(false);
      expect(result.groups[0]?.rolls[0]).toEqual({
        value: 20,
        discarded: false,
        isMax: true,
        isMin: false,
        rerolledCount: 0,
      });
    });

    it("avalia falha crítica natural 1 em `1d20 - 2`", () => {
      const rng = sequenceRngFromFaces([{ face: 1, sides: 20 }]);
      const result = rollDice("1d20 - 2", rng);

      expect(result.expression).toBe("1d20 - 2");
      expect(result.modifier).toBe(-2);
      expect(result.total).toBe(-1);
      expect(result.isCriticalSuccess).toBe(false);
      expect(result.isCriticalFailure).toBe(true);
      expect(result.groups[0]?.rolls[0]?.isMin).toBe(true);
    });

    it("avalia vantagem `2d20kh1 + 7` descartando o menor dado (1 descartado não gera falha crítica)", () => {
      const rng = sequenceRngFromFaces([
        { face: 1, sides: 20 },
        { face: 16, sides: 20 },
      ]);
      const result = rollDice("2d20kh1 + 7", rng);

      expect(result.total).toBe(23);
      expect(result.groups[0]?.rolls[0]?.discarded).toBe(true);
      expect(result.groups[0]?.rolls[1]?.discarded).toBe(false);
      expect(result.isCriticalFailure).toBe(false);
      expect(result.isCriticalSuccess).toBe(false);
    });

    it("avalia desvantagem `2d20kl1 + 3` descartando o 20 (20 descartado não gera sucesso crítico)", () => {
      const rng = sequenceRngFromFaces([
        { face: 20, sides: 20 },
        { face: 8, sides: 20 },
      ]);
      const result = rollDice("2d20kl1 + 3", rng);

      expect(result.total).toBe(11);
      expect(result.groups[0]?.rolls[0]?.discarded).toBe(true);
      expect(result.groups[0]?.rolls[1]?.discarded).toBe(false);
      expect(result.isCriticalSuccess).toBe(false);
    });

    it("desempata `kh` e `kl` mantendo exatamente a quantidade solicitada de dados (`4d6kh3` e `2d20kh1`)", () => {
      const rngTie20 = sequenceRngFromFaces([
        { face: 20, sides: 20 },
        { face: 20, sides: 20 },
      ]);
      const tie20 = rollDice("2d20kh1", rngTie20);
      expect(tie20.total).toBe(20);
      expect(tie20.groups[0]?.rolls.filter((r) => !r.discarded)).toHaveLength(1);
      expect(tie20.isCriticalSuccess).toBe(true);

      const rngStat = sequenceRngFromFaces([
        { face: 6, sides: 6 },
        { face: 2, sides: 6 },
        { face: 4, sides: 6 },
        { face: 2, sides: 6 },
      ]);
      const statRoll = rollDice("4d6kh3", rngStat);
      expect(statRoll.total).toBe(12);
      expect(statRoll.groups[0]?.rolls.map((r) => r.discarded)).toEqual([
        false,
        false,
        false,
        true,
      ]);
    });

    it("não marca crítico para valor 1 ou máximo em dados diferentes de d20", () => {
      const rng = sequenceRngFromFaces([
        { face: 1, sides: 8 },
        { face: 6, sides: 6 },
        { face: 6, sides: 6 },
      ]);
      const result = rollDice("1d8[slashing] + 2d6[fire] + 4", rng);

      expect(result.total).toBe(1 + 12 + 4);
      expect(result.isCriticalSuccess).toBe(false);
      expect(result.isCriticalFailure).toBe(false);
      expect(result.groups[0]?.label).toBe("slashing");
      expect(result.groups[1]?.label).toBe("fire");
      expect(result.damageByLabel).toEqual({
        slashing: 1,
        fire: 12,
      });
    });

    it("suporta grupos negativos de dados (ex.: `1d20 - 1d4 + 2` de Bane)", () => {
      const rng = sequenceRngFromFaces([
        { face: 14, sides: 20 },
        { face: 3, sides: 4 },
      ]);
      const result = rollDice("1d20 - 1d4 + 2", rng);

      expect(result.groups[0]?.subtotal).toBe(14);
      expect(result.groups[1]?.subtotal).toBe(-3);
      expect(result.total).toBe(13);
    });

    it("valida intervalo do RNG injetado", () => {
      expect(() => rollDice("1d20", () => 1)).toThrow(RangeError);
      expect(() => rollDice("1d20", () => -0.1)).toThrow(RangeError);
      expect(() => rollDice("1d20", () => Number.NaN)).toThrow(RangeError);
    });
  });

  describe("rerollDie (Heroic Inspiration 5.5e)", () => {
    it("rerrola qualquer dado de forma imutável e recalcula descartes `kl1` e flags críticas", () => {
      const initialRng = sequenceRngFromFaces([
        { face: 1, sides: 20 },
        { face: 15, sides: 20 },
      ]);
      const initial = rollDice("2d20kl1 + 4", initialRng);
      expect(initial.total).toBe(5);
      expect(initial.isCriticalFailure).toBe(true);

      // Jogador usa Heroic Inspiration para rerrolar o dado 0 (que caiu 1) -> tira 20
      const rerollRng = sequenceRngFromFaces([{ face: 20, sides: 20 }]);
      const afterReroll = rerollDie(initial, 0, 0, rerollRng);

      // Verifica imutabilidade do resultado original
      expect(initial.total).toBe(5);
      expect(initial.groups[0]?.rolls[0]?.value).toBe(1);

      // Agora os dados são [20, 15] com kl1 -> mantém 15, descarta 20, total = 19
      expect(afterReroll.groups[0]?.rolls[0]).toEqual({
        value: 20,
        discarded: true,
        isMax: true,
        isMin: false,
        rerolledCount: 1,
      });
      expect(afterReroll.groups[0]?.rolls[1]?.discarded).toBe(false);
      expect(afterReroll.total).toBe(19);
      expect(afterReroll.isCriticalFailure).toBe(false);
      expect(afterReroll.isCriticalSuccess).toBe(false);
    });

    it("lança RangeError para índices de grupo ou dado inválidos", () => {
      const res = rollDice("1d6", sequenceRngFromFaces([{ face: 3, sides: 6 }]));
      expect(() => rerollDie(res, 1, 0)).toThrow(RangeError);
      expect(() => rerollDie(res, -1, 0)).toThrow(RangeError);
      expect(() => rerollDie(res, 0, 1)).toThrow(RangeError);
    });
  });

  describe("rollCriticalDamage", () => {
    it("dobra a quantidade de cada termo de dado mantendo modificadores fixos e rótulos intactos", () => {
      const rng = sequenceRngFromFaces([
        { face: 6, sides: 8 },
        { face: 5, sides: 8 },
        { face: 4, sides: 6 },
        { face: 3, sides: 6 },
        { face: 6, sides: 6 },
        { face: 2, sides: 6 },
      ]);

      const crit = rollCriticalDamage("1d8[slashing] + 2d6[fire] + 4", rng);

      expect(crit.expression).toBe("2d8[slashing] + 4d6[fire] + 4");
      expect(crit.modifier).toBe(4);
      expect(crit.groups[0]?.count).toBe(2);
      expect(crit.groups[1]?.count).toBe(4);
      expect(crit.total).toBe(6 + 5 + (4 + 3 + 6 + 2) + 4);
      expect(crit.damageByLabel).toEqual({
        slashing: 11,
        fire: 15,
      });
    });
  });
});
