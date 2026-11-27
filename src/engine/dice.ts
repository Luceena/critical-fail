import type { RandomNumberGenerator } from "@/types/vtt";

export type KeepMode = "kh" | "kl";

export interface KeepRule {
  mode: KeepMode;
  count: number;
}

export interface ParsedDiceGroup {
  sign: 1 | -1;
  count: number;
  sides: number;
  keep?: KeepRule;
  label?: string;
}

export interface ParsedDiceExpression {
  normalized: string;
  groups: ParsedDiceGroup[];
  modifier: number;
}

export interface DieRoll {
  value: number;
  discarded: boolean;
  isMax: boolean;
  isMin: boolean;
  rerolledCount: number;
}

export interface RolledDiceGroup extends ParsedDiceGroup {
  rolls: DieRoll[];
  subtotal: number;
}

export interface RollResult {
  expression: string;
  groups: RolledDiceGroup[];
  modifier: number;
  total: number;
  damageByLabel: Record<string, number>;
  isCriticalSuccess: boolean;
  isCriticalFailure: boolean;
}

export class DiceExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DiceExpressionError";
  }
}

const MAX_DICE_PER_GROUP = 1000;
const MAX_DIE_SIDES = 10000;

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/**
 * Rola um único dado de `sides` faces usando o gerador injetado (padrão `Math.random`).
 */
export function rollSingleDie(
  sides: number,
  rng: RandomNumberGenerator = Math.random,
): number {
  const sample = rng();
  if (!Number.isFinite(sample) || sample < 0 || sample >= 1) {
    throw new RangeError(
      `RNG inválido: esperado número no intervalo [0, 1), recebido ${String(sample)}.`,
    );
  }
  return Math.floor(sample * sides) + 1;
}

/**
 * Reconstrói uma fórmula canônica normalizada a partir dos grupos e modificador fixo.
 */
export function formatParsedExpression(
  groups: readonly ParsedDiceGroup[],
  modifier: number,
): string {
  const parts: string[] = [];

  groups.forEach((group, index) => {
    const keepPart = group.keep ? `${group.keep.mode}${group.keep.count}` : "";
    const labelPart = group.label ? `[${group.label}]` : "";
    const core = `${group.count}d${group.sides}${keepPart}${labelPart}`;

    if (index === 0) {
      parts.push(group.sign === -1 ? `-${core}` : core);
    } else {
      parts.push(group.sign === -1 ? ` - ${core}` : ` + ${core}`);
    }
  });

  const cleanModifier = normalizeZero(modifier);
  if (parts.length === 0) {
    return `${cleanModifier}`;
  }

  if (cleanModifier > 0) {
    parts.push(` + ${cleanModifier}`);
  } else if (cleanModifier < 0) {
    parts.push(` - ${Math.abs(cleanModifier)}`);
  }

  return parts.join("");
}

const TERM_SCANNER =
  /\s*([+-])?\s*(?:(\d*)[dD](\d+)(?:([kK][hHlL])(\d+))?(?:\[([^\]]*)\])?|(\d+))/y;

/**
 * Faz o parse e validação estrita de uma expressão de dados D&D.
 */
export function parseDiceExpression(expression: string): ParsedDiceExpression {
  const trimmed = expression.trim();
  if (trimmed.length === 0) {
    throw new DiceExpressionError("A expressão de dados não pode ser vazia.");
  }

  const groups: ParsedDiceGroup[] = [];
  let modifier = 0;
  let cursor = 0;
  let termIndex = 0;

  while (cursor < trimmed.length) {
    TERM_SCANNER.lastIndex = cursor;
    const match = TERM_SCANNER.exec(trimmed);

    if (!match) {
      throw new DiceExpressionError(
        `Sintaxe inválida na expressão "${expression}" próximo de "${trimmed.slice(cursor)}".`,
      );
    }

    const [
      ,
      rawSign,
      rawCount,
      rawSides,
      rawKeepMode,
      rawKeepCount,
      rawLabel,
      rawFlatMod,
    ] = match;

    if (termIndex > 0 && rawSign === undefined) {
      throw new DiceExpressionError(
        `Operador '+' ou '-' ausente antes de "${trimmed.slice(cursor)}" em "${expression}".`,
      );
    }

    const sign: 1 | -1 = rawSign === "-" ? -1 : 1;

    if (rawFlatMod !== undefined) {
      const value = Number(rawFlatMod);
      if (!Number.isSafeInteger(value)) {
        throw new DiceExpressionError(
          `Modificador numérico inválido: "${rawFlatMod}".`,
        );
      }
      modifier += sign * value;
    } else {
      const count = rawCount === "" ? 1 : Number(rawCount);
      const sides = Number(rawSides);

      if (
        !Number.isInteger(count) ||
        count < 1 ||
        count > MAX_DICE_PER_GROUP
      ) {
        throw new DiceExpressionError(
          `Quantidade de dados inválida (${String(count)}) em "${expression}".`,
        );
      }

      if (!Number.isInteger(sides) || sides < 1 || sides > MAX_DIE_SIDES) {
        throw new DiceExpressionError(
          `Número de faces inválido (d${String(sides)}) em "${expression}".`,
        );
      }

      const group: ParsedDiceGroup = {
        sign,
        count,
        sides,
      };

      if (rawKeepMode !== undefined && rawKeepCount !== undefined) {
        const keepMode = rawKeepMode.toLowerCase() as KeepMode;
        const keepCount = Number(rawKeepCount);

        if (!Number.isInteger(keepCount) || keepCount < 1 || keepCount > count) {
          throw new DiceExpressionError(
            `Regra ${keepMode}${String(keepCount)} inválida para ${count}d${sides}.`,
          );
        }

        group.keep = {
          mode: keepMode,
          count: keepCount,
        };
      }

      if (rawLabel !== undefined) {
        const cleanLabel = rawLabel.trim();
        if (cleanLabel.length === 0) {
          throw new DiceExpressionError(
            `Rótulo de dano vazio "[]" em "${expression}".`,
          );
        }
        group.label = cleanLabel;
      }

      groups.push(group);
    }

    cursor = TERM_SCANNER.lastIndex;
    termIndex += 1;
  }

  const normalizedModifier = normalizeZero(modifier);
  return {
    normalized: formatParsedExpression(groups, normalizedModifier),
    groups,
    modifier: normalizedModifier,
  };
}

interface RawDieState {
  value: number;
  rerolledCount: number;
}

function finalizeDiceGroup(
  spec: ParsedDiceGroup,
  rawRolls: readonly RawDieState[],
): RolledDiceGroup {
  const keptIndices = new Set<number>();

  if (!spec.keep) {
    for (let i = 0; i < rawRolls.length; i += 1) {
      keptIndices.add(i);
    }
  } else {
    const indices = rawRolls.map((_, idx) => idx);
    indices.sort((a, b) => {
      const valA = rawRolls[a]!.value;
      const valB = rawRolls[b]!.value;
      if (valA !== valB) {
        return spec.keep!.mode === "kh" ? valB - valA : valA - valB;
      }
      return a - b;
    });

    for (const keptIndex of indices.slice(0, spec.keep.count)) {
      keptIndices.add(keptIndex);
    }
  }

  const rolls: DieRoll[] = rawRolls.map((raw, index) => ({
    value: raw.value,
    discarded: !keptIndices.has(index),
    isMax: raw.value === spec.sides,
    isMin: raw.value === 1,
    rerolledCount: raw.rerolledCount,
  }));

  const keptSum = rolls.reduce(
    (sum, die) => (die.discarded ? sum : sum + die.value),
    0,
  );

  const group: RolledDiceGroup = {
    sign: spec.sign,
    count: spec.count,
    sides: spec.sides,
    rolls,
    subtotal: normalizeZero(spec.sign * keptSum),
  };

  if (spec.keep) {
    group.keep = { ...spec.keep };
  }
  if (spec.label !== undefined) {
    group.label = spec.label;
  }

  return group;
}

function finalizeRollResult(
  expression: string,
  groups: RolledDiceGroup[],
  modifier: number,
): RollResult {
  const cleanModifier = normalizeZero(modifier);
  const diceSum = groups.reduce((acc, group) => acc + group.subtotal, 0);
  const total = normalizeZero(diceSum + cleanModifier);

  const damageByLabel: Record<string, number> = {};
  for (const group of groups) {
    if (group.label !== undefined) {
      damageByLabel[group.label] = normalizeZero(
        (damageByLabel[group.label] ?? 0) + group.subtotal,
      );
    }
  }

  const isCriticalSuccess = groups.some(
    (group) =>
      group.sides === 20 &&
      group.rolls.some((die) => !die.discarded && die.value === 20),
  );

  const isCriticalFailure = groups.some(
    (group) =>
      group.sides === 20 &&
      group.rolls.some((die) => !die.discarded && die.value === 1),
  );

  return {
    expression,
    groups,
    modifier: cleanModifier,
    total,
    damageByLabel,
    isCriticalSuccess,
    isCriticalFailure,
  };
}

function evaluateParsedExpression(
  parsed: ParsedDiceExpression,
  rng: RandomNumberGenerator,
): RollResult {
  const rolledGroups = parsed.groups.map((spec) => {
    const rawRolls: RawDieState[] = Array.from({ length: spec.count }, () => ({
      value: rollSingleDie(spec.sides, rng),
      rerolledCount: 0,
    }));
    return finalizeDiceGroup(spec, rawRolls);
  });

  return finalizeRollResult(parsed.normalized, rolledGroups, parsed.modifier);
}

/**
 * Avalia uma expressão completa de dados (ex.: `2d20kh1 + 7`, `1d8[slashing] + 2d6[fire] + 4`).
 */
export function rollDice(
  expression: string,
  rng: RandomNumberGenerator = Math.random,
): RollResult {
  const parsed = parseDiceExpression(expression);
  return evaluateParsedExpression(parsed, rng);
}

/**
 * Rerrola um dado individual dentro de um `RollResult` (ex.: `Heroic Inspiration` no D&D 5.5e),
 * recalculando imutavelmente descartes (`kh`/`kl`), subtotais, total e críticos.
 */
export function rerollDie(
  result: RollResult,
  groupIndex: number,
  dieIndex: number,
  rng: RandomNumberGenerator = Math.random,
): RollResult {
  if (
    !Number.isInteger(groupIndex) ||
    groupIndex < 0 ||
    groupIndex >= result.groups.length
  ) {
    throw new RangeError(
      `Índice de grupo inválido (${String(groupIndex)}) para resultado com ${result.groups.length} grupo(s).`,
    );
  }

  const targetGroup = result.groups[groupIndex]!;
  if (
    !Number.isInteger(dieIndex) ||
    dieIndex < 0 ||
    dieIndex >= targetGroup.rolls.length
  ) {
    throw new RangeError(
      `Índice de dado inválido (${String(dieIndex)}) para grupo com ${targetGroup.rolls.length} dado(s).`,
    );
  }

  const newValue = rollSingleDie(targetGroup.sides, rng);

  const updatedGroups = result.groups.map((group, gIdx) => {
    if (gIdx !== groupIndex) {
      return {
        ...group,
        keep: group.keep ? { ...group.keep } : undefined,
        rolls: group.rolls.map((die) => ({ ...die })),
      };
    }

    const rawRolls: RawDieState[] = group.rolls.map((die, dIdx) =>
      dIdx === dieIndex
        ? { value: newValue, rerolledCount: die.rerolledCount + 1 }
        : { value: die.value, rerolledCount: die.rerolledCount },
    );

    return finalizeDiceGroup(group, rawRolls);
  });

  return finalizeRollResult(result.expression, updatedGroups, result.modifier);
}

/**
 * Rola dano de acerto crítico segundo o D&D 5.5e: dobra a quantidade de dados
 * de cada termo de dado e preserva os modificadores fixos intactos.
 */
export function rollCriticalDamage(
  expression: string,
  rng: RandomNumberGenerator = Math.random,
): RollResult {
  const parsed = parseDiceExpression(expression);
  const doubledGroups: ParsedDiceGroup[] = parsed.groups.map((group) => {
    const doubledCount = group.count * 2;
    if (doubledCount > MAX_DICE_PER_GROUP) {
      throw new DiceExpressionError(
        `Quantidade de dados críticos excede o limite (${MAX_DICE_PER_GROUP}).`,
      );
    }
    return {
      ...group,
      count: doubledCount,
      keep: group.keep ? { ...group.keep } : undefined,
    };
  });

  const criticalParsed: ParsedDiceExpression = {
    normalized: formatParsedExpression(doubledGroups, parsed.modifier),
    groups: doubledGroups,
    modifier: parsed.modifier,
  };

  return evaluateParsedExpression(criticalParsed, rng);
}
