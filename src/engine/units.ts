import type { DistanceUnit } from "@/types/vtt";

/**
 * Constantes canônicas de escala tática do D&D 5.5e (2024).
 * 1 quadrado tático = 5 pés (ft) = 1,5 metro (m).
 */
export const FEET_PER_SQUARE = 5;
export const METERS_PER_SQUARE = 1.5;

const ptBrNumberFormatter = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2,
  useGrouping: false,
});

/**
 * Normaliza imprecisões de ponto flutuante IEEE-754 (ex.: 0.30000000000000004 -> 0.3)
 * e evita o valor `-0`.
 */
function normalizePrecision(value: number): number {
  const rounded = Number(value.toFixed(6));
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Converte pés (`ft`) para metros (`m`) segundo a proporção tática D&D (`5 ft = 1.5 m`).
 */
export function feetToMeters(ft: number): number {
  return normalizePrecision((ft * 3) / 10);
}

/**
 * Converte metros (`m`) para pés (`ft`) segundo a proporção tática D&D (`1.5 m = 5 ft`).
 */
export function metersToFeet(m: number): number {
  return normalizePrecision((m * 10) / 3);
}

/**
 * Converte pés (`ft`) em quantidade de quadrados táticos (`5 ft = 1 quadrado`).
 */
export function feetToSquares(ft: number): number {
  return normalizePrecision(ft / FEET_PER_SQUARE);
}

/**
 * Converte quadrados táticos para pés canônicos (`1 quadrado = 5 ft`).
 */
export function squaresToFeet(squares: number): number {
  return normalizePrecision(squares * FEET_PER_SQUARE);
}

/**
 * Formata uma distância canônica (em `feet`) para exibição na UI em `'ft'` ou `'m'` (padrão PT-BR).
 *
 * Exemplos:
 * - `formatDistance(30, 'ft')` -> `'30 ft'`
 * - `formatDistance(30, 'm')`  -> `'9 m'`
 * - `formatDistance(5, 'ft')`  -> `'5 ft'`
 * - `formatDistance(5, 'm')`   -> `'1,5 m'`
 */
export function formatDistance(feet: number, unit: DistanceUnit): string {
  const numericValue =
    unit === "m" ? feetToMeters(feet) : normalizePrecision(feet);
  return `${ptBrNumberFormatter.format(numericValue)} ${unit}`;
}
