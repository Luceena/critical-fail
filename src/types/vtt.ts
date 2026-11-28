/**
 * Unidade de exibição espacial na interface.
 * Internamente, o banco de dados e `src/engine/` SEMPRE armazenam valores em `feet` (`ft`).
 */
export type DistanceUnit = "ft" | "m";

/**
 * Modo de operação da sessão: conectado ao Supabase ou rodando localmente em modo demo.
 */
export type RuntimeMode = "supabase" | "local-demo";

/**
 * Papel do participante na campanha/mesa.
 */
export type MemberRole = "gm" | "player";

/**
 * Escopo de visibilidade de uma mensagem ou rolagem na sala.
 */
export type RollVisibility = "public" | "gm_only" | "blind";

/**
 * Tipo de registro no log da sala.
 */
export type LogEntryKind = "chat" | "roll";

/**
 * Gerador de número pseudoaleatório injetável no intervalo `[0, 1)`.
 */
export type RandomNumberGenerator = () => number;

/**
 * Atributos primários (exibidos em PT-BR na UI, chaves canônicas no código).
 */
export type AbilityKey = "str" | "dex" | "con" | "int" | "wis" | "cha";

/**
 * Chaves semânticas de classe D&D 5.5e (desacopladas de ícones/temas visuais).
 */
export type CharacterClassKey =
  | "fighter"
  | "wizard"
  | "rogue"
  | "cleric"
  | "paladin"
  | "ranger"
  | "barbarian"
  | "bard"
  | "druid"
  | "monk"
  | "sorcerer"
  | "warlock"
  | "other";

/**
 * Categorias semânticas de armas para mapeamento visual desacoplado.
 */
export type WeaponCategory =
  | "sword"
  | "axe"
  | "hammer"
  | "mace"
  | "dagger"
  | "bow"
  | "staff"
  | "other";

/**
 * As 18 perícias oficiais do D&D 5.5e (nomes exibidos em PT-BR via catálogo do engine).
 */
export type SkillKey =
  | "acrobatics"
  | "animal_handling"
  | "arcana"
  | "athletics"
  | "deception"
  | "history"
  | "insight"
  | "intimidation"
  | "investigation"
  | "medicine"
  | "nature"
  | "perception"
  | "performance"
  | "persuasion"
  | "religion"
  | "sleight_of_hand"
  | "stealth"
  | "survival";

/**
 * Grau de proficiência em perícia, salvaguarda ou ferramenta.
 */
export type ProficiencyRank = "none" | "half" | "proficient" | "expertise";

/**
 * Modo final de rolagem de um D20 Test após resolução de vantagens/desvantagens.
 */
export type RollMode = "normal" | "advantage" | "disadvantage";

/**
 * Categoria técnica de um D20 Test segundo o D&D 5.5e (2024).
 */
export type D20TestKind = "attack" | "ability_check" | "saving_throw";

/**
 * Níveis de Exaustão segundo as regras do D&D 5.5e (2024).
 * Cada nível aplica `-2 * nível` em todos os D20 Tests e `-5 ft * nível` no deslocamento.
 * O nível 6 resulta em morte.
 */
export type ExhaustionLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/**
 * Propriedades de Weapon Mastery do D&D 5.5e (mantidas em Inglês por convenção do projeto).
 */
export type WeaponMastery =
  | "Cleave"
  | "Graze"
  | "Nick"
  | "Push"
  | "Sap"
  | "Slow"
  | "Topple"
  | "Vex";

/**
 * Condições oficiais do D&D 5.5e (2024) + estados táticos de Weapon Mastery.
 */
export type ConditionKey =
  | "Blinded"
  | "Charmed"
  | "Deafened"
  | "Frightened"
  | "Grappled"
  | "Incapacitated"
  | "Invisible"
  | "Paralyzed"
  | "Petrified"
  | "Poisoned"
  | "Prone"
  | "Restrained"
  | "Stunned"
  | "Unconscious"
  | "Vexed"
  | "Sapped"
  | "Slowed";

/**
 * Condição ativa aplicada a um combatente ou token, com duração opcional em rodadas.
 */
export interface ActiveCondition {
  key: ConditionKey;
  /** `null` = indefinida; inteiro >= 1 = expira após N inícios de turno da criatura. */
  remainingRounds: number | null;
}

/**
 * Coordenada tática na grade 2D (em pés canônicos a partir da origem do mapa).
 */
export interface TacticalPointFeet {
  xFeet: number;
  yFeet: number;
}

/**
 * Metadados básicos de um token no canvas tático.
 */
export interface TokenSummary {
  id: string;
  name: string;
  position: TacticalPointFeet;
  sizeFeet: number;
  hpCurrent: number;
  hpMax: number;
  hpTemp: number;
  exhaustion: ExhaustionLevel;
  heroicInspiration: boolean;
}
