import type { RollResult } from "@/engine/dice";
import type {
  AbilityKey,
  D20TestKind,
  DistanceUnit,
  ExhaustionLevel,
  LogEntryKind,
  MemberRole,
  ProficiencyRank,
  RollMode,
  RollVisibility,
  SkillKey,
  TokenSummary,
  WeaponMastery,
} from "./vtt";

/**
 * Estrutura JSONB tipada para fichas de personagem/NPC armazenadas na tabela `characters`.
 */
export interface CharacterSheetData {
  level: number;
  className: string;
  ancestry: string;
  abilityScores: Record<AbilityKey, number>;
  speedFeet: number;
  armorClass: number;
  hpCurrent: number;
  hpMax: number;
  hpTemp: number;
  hitDiceRemaining: number;
  hitDiceMax: number;
  hitDieSides: number;
  exhaustion: ExhaustionLevel;
  heroicInspiration: boolean;
  isConcentrating: boolean;
  skills: Partial<Record<SkillKey, ProficiencyRank>>;
  savingThrows: Partial<Record<AbilityKey, ProficiencyRank>>;
  weaponMasteries: WeaponMastery[];
}

/**
 * Estrutura JSONB tipada de Fog of War de uma cena na tabela `scenes`.
 */
export interface FogStateData {
  enabled: boolean;
  revealedCells: string[];
}

/**
 * Estrutura JSONB tipada de tokens posicionados em uma cena na tabela `scenes`.
 */
export interface TokensStateData {
  tokens: TokenSummary[];
}

/**
 * Payload JSONB tipado de cada item em `roll_logs` e no feed em tempo real da sala.
 */
export interface RollLogPayload {
  /** Texto da mensagem de chat ou descrição/arma associada à rolagem. */
  text?: string;
  /** Resultado detalhado da rolagem quando `kind === "roll"`. */
  rollResult?: RollResult;
  /** Metadados opcionais quando originado de um `D20 Test`. */
  d20Test?: {
    kind: D20TestKind;
    rollMode: RollMode;
    exhaustion: ExhaustionLevel;
    exhaustionPenalty: number;
    target?: number;
    succeeded?: boolean;
  };
  /** Maestria de arma associada ao ataque (D&D 5.5e). */
  weaponMastery?: WeaponMastery;
  /** Expressão de dano sugerida para botão rápido de Rolar Dano / Dano Crítico. */
  damageFormula?: string;
  /** Sinaliza se esta rolagem é um dano crítico dobrado. */
  isCriticalDamageRoll?: boolean;
  /** Nome de quem acionou Heroic Inspiration por último neste card. */
  heroicInspirationUsedBy?: string;
}

/**
 * Resumo de campanha exibido no Lobby e sincronizado na sala.
 */
export interface CampaignSummary {
  id: string;
  name: string;
  inviteCode: string;
  defaultUnit: DistanceUnit;
  activeSceneId: string | null;
  createdAt: string;
}

/**
 * Participante conectado via Presence na sala atual.
 */
export interface RoomParticipant {
  memberId: string;
  displayName: string;
  role: MemberRole;
  color: string;
  lastSeenAt: number;
}

/**
 * Registro completo de chat ou rolagem trafegado na sala.
 */
export interface RoomLogEntry {
  id: string;
  campaignId: string;
  authorId: string;
  authorName: string;
  authorRole: MemberRole;
  authorColor: string;
  visibility: RollVisibility;
  kind: LogEntryKind;
  payload: RollLogPayload;
  createdAt: string;
}
