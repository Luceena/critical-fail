import type { RollResult } from "@/engine/dice";
import type {
  AbilityKey,
  CharacterClassKey,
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
  WeaponCategory,
  WeaponMastery,
} from "./vtt";

export type SpellCircle = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface DeathSavesState {
  successes: 0 | 1 | 2 | 3;
  failures: 0 | 1 | 2 | 3;
}

export interface ActionEconomyState {
  actionUsed: boolean;
  bonusActionUsed: boolean;
  reactionUsed: boolean;
  nickUsed: boolean;
}

export interface CharacterWeapon {
  id: string;
  name: string;
  category: WeaponCategory;
  ability: AbilityKey;
  proficient: boolean;
  magicBonus: number;
  /** Dados base de dano sem modificador de atributo (ex.: `1d8[slashing]`). */
  damageFormula: string;
  rangeFeet?: number;
  weaponMastery?: WeaponMastery;
  isNickWeapon?: boolean;
}

export interface SpellSlotPool {
  used: number;
  max: number;
}

export interface PreparedSpell {
  id: string;
  name: string;
  /** `0` para Truque (Cantrip), `1..9` para círculos de magia. */
  level: 0 | SpellCircle;
  concentration: boolean;
  isAttackRoll?: boolean;
  saveAbility?: AbilityKey;
  damageFormula?: string;
  rangeFeet?: number;
  summaryPtBr?: string;
}

export interface SpellcastingState {
  ability: AbilityKey | null;
  slots: Partial<Record<SpellCircle, SpellSlotPool>>;
  spells: PreparedSpell[];
}

export interface InventoryItem {
  id: string;
  name: string;
  quantity: number;
  weightLb?: number;
  equipped?: boolean;
  requiresAttunement?: boolean;
  attuned?: boolean;
}

export interface CurrencyPurse {
  cp: number;
  sp: number;
  ep: number;
  gp: number;
  pp: number;
}

export interface CharacterFeature {
  id: string;
  name: string;
  originPtBr: string;
  summaryPtBr: string;
}

/**
 * Estrutura JSONB tipada para fichas completas D&D 5.5e armazenadas na tabela `characters`.
 */
export interface CharacterSheetData {
  name: string;
  ancestry: string;
  background: string;
  classKey: CharacterClassKey;
  className: string;
  subclass: string;
  level: number;
  xp: number;
  armorClass: number;
  initiativeBonusOverride?: number;
  speedFeet: number;
  hpCurrent: number;
  hpMax: number;
  hpTemp: number;
  hitDiceRemaining: number;
  hitDiceMax: number;
  hitDieSides: number;
  deathSaves: DeathSavesState;
  exhaustion: ExhaustionLevel;
  heroicInspiration: boolean;
  isConcentrating: boolean;
  concentratingSpellName?: string;
  abilityScores: Record<AbilityKey, number>;
  savingThrows: Partial<Record<AbilityKey, ProficiencyRank>>;
  skills: Partial<Record<SkillKey, ProficiencyRank>>;
  favoriteSkills: SkillKey[];
  weapons: CharacterWeapon[];
  weaponMasteries: WeaponMastery[];
  spellcasting: SpellcastingState;
  inventory: InventoryItem[];
  coins: CurrencyPurse;
  features: CharacterFeature[];
  actionEconomy: ActionEconomyState;
}

/**
 * Entidade de personagem sincronizada na campanha/sala.
 */
export interface CampaignCharacter {
  id: string;
  campaignId: string;
  ownerMemberId: string | null;
  sheet: CharacterSheetData;
  updatedAt: string;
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
  /** Alerta automático de Salvaguarda de Concentração disparado ao sofrer dano concentrando. */
  concentrationPrompt?: {
    characterId: string;
    characterName: string;
    dc: number;
    spellName?: string;
  };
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
