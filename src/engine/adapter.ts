import type { ExhaustionLevel } from "@/types/vtt";
import {
  applyDamage,
  applyHealing,
  applyLongRest,
  applyTempHp,
  getAbilityModifier,
  getEffectiveSpeedFeet,
  getProficiencyBonus,
  performD20Test,
  type ApplyDamageOptions,
  type D20TestParams,
  type D20TestResult,
  type DamageApplicationResult,
  type HealthState,
  type RestCharacterState,
} from "./dnd55e";

/**
 * Contrato agnóstico de sistema de regras d20 para o TableTop VTT,
 * permitindo suportar D&D 5.5e (padrão) e variantes d20 futuras sem acoplar a UI.
 */
export interface RuleSystemAdapter {
  readonly id: string;
  readonly name: string;
  readonly edition: string;
  getAbilityModifier(score: number): number;
  getProficiencyBonus(level: number): number;
  getEffectiveSpeedFeet(
    baseSpeedFeet: number,
    exhaustion?: ExhaustionLevel,
    extraSpeedReductionFeet?: number,
  ): number;
  performD20Test(params: D20TestParams): D20TestResult;
  applyDamage(
    state: HealthState,
    damage: number,
    options?: ApplyDamageOptions,
  ): DamageApplicationResult;
  applyHealing(state: HealthState, healing: number): HealthState;
  applyTempHp(currentTempHp: number, incomingTempHp: number): number;
  applyLongRest(state: RestCharacterState): RestCharacterState;
}

/**
 * Implementação padrão do adaptador para D&D 5.5e (Regras de 2024).
 */
export const dnd55eAdapter: RuleSystemAdapter = {
  id: "dnd-5.5e-2024",
  name: "Dungeons & Dragons 5.5e",
  edition: "2024",
  getAbilityModifier,
  getProficiencyBonus,
  getEffectiveSpeedFeet,
  performD20Test,
  applyDamage,
  applyHealing,
  applyTempHp,
  applyLongRest,
};
