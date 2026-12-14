import type { RollResult } from "@/engine/dice";
import type { AreaShapeKind } from "@/engine/grid";
import type {
  AbilityKey,
  ActiveCondition,
  CharacterClassKey,
  ConditionKey,
  D20TestKind,
  DistanceUnit,
  ExhaustionLevel,
  LogEntryKind,
  MemberRole,
  ProficiencyRank,
  RollMode,
  RollVisibility,
  SkillKey,
  TacticalPointFeet,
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

export interface SpellAreaTemplate {
  kind: AreaShapeKind;
  sizeFeet: number;
  color?: string;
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
  areaTemplate?: SpellAreaTemplate;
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

// ============================================================================
// Cenas Táticas, Tokens, Áreas 5.5e e Fog of War (Fase 4)
// ============================================================================

export type SceneBackdropTheme = "crypt" | "forest" | "arcane" | "tavern";

export type TokenDisposition = "ally" | "hostile" | "neutral";

export type FogShapeOperation =
  | {
      id: string;
      mode: "reveal" | "cover";
      shape: "rect";
      xFeet: number;
      yFeet: number;
      widthFeet: number;
      heightFeet: number;
    }
  | {
      id: string;
      mode: "reveal" | "cover";
      shape: "polygon";
      /** Pares `[x1, y1, x2, y2, ...]` em pés canônicos. */
      pointsFeet: number[];
    }
  | {
      id: string;
      mode: "reveal" | "cover";
      shape: "brush";
      /** Traço `[x1, y1, x2, y2, ...]` em pés canônicos. */
      pointsFeet: number[];
      radiusFeet: number;
    };

/**
 * Estrutura JSONB tipada de Fog of War de uma cena na tabela `scenes`.
 */
export interface FogStateData {
  enabled: boolean;
  baseState?: "covered" | "revealed";
  operations?: FogShapeOperation[];
  revealedCells: string[];
}

/**
 * Token posicionado no mapa tático, podendo estar vinculado a um `CampaignCharacter`.
 */
export interface SceneToken extends TokenSummary {
  characterId?: string | null;
  disposition: TokenDisposition;
  color: string;
  avatarUrl?: string | null;
  hiddenFromPlayers?: boolean;
  isConcentrating?: boolean;
  conditions?: ActiveCondition[];
  ownerMemberId?: string | null;
  /** Elevação vertical em pés canônicos (`0` = chão; positivo = voando; negativo = submerso). */
  elevationFeet?: number;
}

/**
 * Desenho ou anotação tática feita diretamente sobre o mapa.
 */
export type MapDrawingItem =
  | {
      id: string;
      kind: "freehand";
      color: string;
      strokeWidthPx: number;
      /** Pares `[x1, y1, x2, y2, ...]` em pés canônicos. */
      pointsFeet: number[];
      authorMemberId?: string | null;
    }
  | {
      id: string;
      kind: "arrow";
      color: string;
      strokeWidthPx: number;
      fromFeet: TacticalPointFeet;
      toFeet: TacticalPointFeet;
      authorMemberId?: string | null;
    }
  | {
      id: string;
      kind: "text";
      color: string;
      positionFeet: TacticalPointFeet;
      text: string;
      fontSizePx?: number;
      authorMemberId?: string | null;
    };

/**
 * Template de Área de Efeito D&D 5.5e posicionado sobre o mapa.
 */
export interface PlacedAreaTemplate {
  id: string;
  kind: AreaShapeKind;
  label?: string;
  color: string;
  originFeet: TacticalPointFeet;
  sizeFeet: number;
  widthFeet?: number;
  rotationDeg: number;
  attachedTokenId?: string | null;
  casterCharacterId?: string | null;
  concentrationLinked?: boolean;
  /** Membro que colocou o template (gravado pelo servidor para jogadores). */
  placedByMemberId?: string | null;
}

/**
 * Estrutura JSONB tipada de tokens e elementos táticos na tabela `scenes`.
 */
export interface TokensStateData {
  tokens: SceneToken[];
  templates?: PlacedAreaTemplate[];
  drawings?: MapDrawingItem[];
  backdropTheme?: SceneBackdropTheme;
  gridOpacity?: number;
  gridColor?: string;
  mapWidthFeet?: number;
  mapHeightFeet?: number;
}

/**
 * Entidade completa de cena tática (1:1 com a tabela `scenes` do Drizzle ORM).
 */
export interface TacticalScene {
  id: string;
  campaignId: string;
  name: string;
  mapImageUrl: string | null;
  gridSizePx: number;
  gridOffsetX: number;
  gridOffsetY: number;
  fogState: FogStateData;
  tokensState: TokensStateData;
}

/**
 * Estado efêmero de régua medida ao vivo por um participante (não persistido no banco).
 */
export interface EphemeralRulerState {
  memberId: string;
  authorName: string;
  color: string;
  fromFeet: TacticalPointFeet;
  toFeet: TacticalPointFeet;
}

/**
 * Evento efêmero de Ping visual animado no mapa.
 */
export interface MapPingEvent {
  id: string;
  authorName: string;
  color: string;
  pointFeet: TacticalPointFeet;
  createdAt: number;
}

// ============================================================================
// Combate em Tempo Real, Bestiário SRD 5.2 e Handouts (Fase 5)
// ============================================================================

export interface CombatantEntry {
  id: string;
  tokenId: string | null;
  characterId: string | null;
  name: string;
  disposition: TokenDisposition;
  initiativeTotal: number;
  dexModifier: number;
  tieBreakerOrder: number;
  conditions: ActiveCondition[];
  hiddenFromPlayers?: boolean;
}

export interface CombatEncounterState {
  active: boolean;
  sceneId: string | null;
  round: number;
  activeTurnIndex: number;
  combatants: CombatantEntry[];
  /**
   * Só na projeção para jogadores: o turno ativo pertence a um combatente oculto
   * (`activeTurnIndex` fica `-1`).
   */
  hiddenTurnActive?: boolean;
}

export interface MonsterAttackAction {
  id: string;
  name: string;
  attackBonus: number;
  reachOrRangeFeet: number;
  damageFormula: string;
  summaryPtBr?: string;
}

export interface MonsterStatBlock {
  id: string;
  name: string;
  sizeFeet: 5 | 10 | 15 | 20;
  creatureTypePtBr: string;
  challengeRating: string;
  armorClass: number;
  hpMax: number;
  speedFeet: number;
  abilityScores: Record<AbilityKey, number>;
  color: string;
  attacks: MonsterAttackAction[];
  traitsPtBr: string[];
}

export interface CampaignHandout {
  id: string;
  title: string;
  content: string;
  imageUrl: string | null;
  sharedAt: string;
  sharedBy: string;
}

export type { ConditionKey };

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
  /** Sinaliza que a rolagem é de dano (habilita aplicar o total em um token alvo). */
  isDamageRoll?: boolean;
  /** Personagem que fez a rolagem (o servidor consome a Heroic Inspiration dele no reroll). */
  characterId?: string;
  /** Nome de quem acionou Heroic Inspiration por último neste card. */
  heroicInspirationUsedBy?: string;
  /** Alerta automático de Salvaguarda de Concentração disparado ao sofrer dano concentrando. */
  concentrationPrompt?: {
    characterId: string;
    characterName: string;
    dc: number;
    spellName?: string;
  };
  /** Metadados auxiliares de autor para reconstrução fiel ao ler de `roll_logs`. */
  authorId?: string;
  authorColor?: string;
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
 * Snapshot completo do estado sincronizado da sala (handshake `room:state_snapshot` e hidratação DB).
 */
export interface RoomStateSnapshot {
  campaign: CampaignSummary;
  characters: CampaignCharacter[];
  scenes: TacticalScene[];
  activeSceneId: string | null;
  encounter: CombatEncounterState;
  logs: RoomLogEntry[];
  activeSharedHandout?: CampaignHandout | null;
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

// ============================================================================
// Papéis no servidor (Supabase): vínculo de membro e escritas de jogador
// ============================================================================

/**
 * Linha de `campaign_members` (o papel vem do servidor no modo Supabase).
 */
export interface CampaignMemberSummary {
  id: string;
  campaignId: string;
  userId: string;
  displayName: string;
  role: MemberRole;
  color: string;
}

/**
 * Operações de cena que um jogador pode gravar (RPC `player_scene_op`).
 * O servidor confere posse do token/personagem antes de aplicar.
 */
export type PlayerSceneOp =
  | { kind: "move_token"; tokenId: string; xFeet: number; yFeet: number }
  | { kind: "add_own_token"; token: SceneToken }
  | {
      kind: "place_template";
      template: PlacedAreaTemplate;
      /** Remove Emanation anterior no mesmo token / concentração anterior do conjurador. */
      replaceExisting?: boolean;
    }
  | { kind: "remove_own_template"; templateId: string }
  | {
      kind: "set_own_concentration";
      characterId: string;
      isConcentrating: boolean;
    }
  | { kind: "set_token_elevation"; tokenId: string; elevationFeet: number }
  | { kind: "add_drawing"; drawing: MapDrawingItem }
  | { kind: "remove_own_drawing"; drawingId: string };
