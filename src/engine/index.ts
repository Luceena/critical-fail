export {
  FEET_PER_SQUARE,
  METERS_PER_SQUARE,
  feetToMeters,
  feetToSquares,
  formatDistance,
  metersToFeet,
  squaresToFeet,
} from "./units";

export {
  DiceExpressionError,
  formatParsedExpression,
  parseDiceExpression,
  rerollDie,
  rollCriticalDamage,
  rollDice,
  rollSingleDie,
  type DieRoll,
  type KeepMode,
  type KeepRule,
  type ParsedDiceExpression,
  type ParsedDiceGroup,
  type RollResult,
  type RolledDiceGroup,
} from "./dice";

export {
  ABILITIES_PT_BR,
  ABILITY_KEYS,
  CONCENTRATION_DC_MAX,
  CONCENTRATION_DC_MIN,
  EXHAUSTION_D20_PENALTY_PER_LEVEL,
  EXHAUSTION_SPEED_PENALTY_FEET_PER_LEVEL,
  LETHAL_EXHAUSTION_LEVEL,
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
  getProficiencyContribution,
  performD20Test,
  resolveRollMode,
  type AbilityMetadata,
  type AbilityScores,
  type ApplyDamageOptions,
  type CalculateSkillBonusParams,
  type D20TestParams,
  type D20TestResult,
  type DamageApplicationResult,
  type HealthState,
  type RestCharacterState,
  type RollModeSources,
  type ShortRestOptions,
  type SkillMetadata,
  type WeaponMasteryMetadata,
} from "./dnd55e";

export { dnd55eAdapter, type RuleSystemAdapter } from "./adapter";

export {
  BLIND_ROLL_MASKED_TEXT,
  filterVisibleLogsForViewer,
  parseChatInput,
  projectLogEntryForViewer,
  type BlindMaskedLogView,
  type FullLogView,
  type HiddenLogView,
  type ParsedChatAction,
  type RollLogEntryView,
  type ViewerContext,
} from "./chat";

export {
  CharacterImportError,
  MAX_ATTUNED_ITEMS,
  applyFullLongRestToSheet,
  buildWeaponAttackStats,
  calculateInitiativeBonus,
  calculateSavingThrowBonus,
  calculateSpellcastingStats,
  countAttunedItems,
  createBlankCharacterSheet,
  createFreshActionEconomy,
  parseCharacterSheetFromJson,
  serializeCharacterSheetToJson,
  type ResolvedWeaponAttack,
} from "./character";

export {
  DEMO_CLERIC_SHEET,
  DEMO_FIGHTER_SHEET,
  DEMO_ROGUE_SHEET,
  DEMO_WIZARD_SHEET,
  createDemoCampaignCharacters,
} from "./presets55e";

export {
  calibrateGridFrom3x3Selection,
  canvasPxDistanceToFeet,
  canvasPxToFeet,
  computeAreaGeometryFeet,
  feetDistanceToCanvasPx,
  feetToCanvasPx,
  getTokenCenterFeet,
  measurePolylineDistanceFeet,
  measureTacticalDistanceFeet,
  measureTokenGapFeet,
  normalizeTokenSizeFeet,
  snapFeetToGrid,
  snapTokenDropCenterToGrid,
  type AreaShapeKind,
  type AreaShapeSpec,
  type CanvasPointPx,
  type ComputedAreaGeometryFeet,
  type DistanceMeasurementMode,
  type EmanationBoundsFeet,
  type GridCalibration,
  type TacticalDistanceMeasurement,
} from "./grid";

export { createDemoCampaignScenes } from "./demoScenes";

export {
  CONDITIONS_55E,
  CONDITION_KEYS,
  advanceCombatTurn,
  conditionBreaksConcentration,
  describeHealth,
  getInitiativeModifiersFromConditions,
  projectEncounterForViewer,
  rewindCombatTurn,
  sortCombatantsByInitiative,
  tickConditionsAtTurnStart,
  type ConditionMetadata,
  type HealthDescriptor,
  type HealthDescriptorKey,
  type ProjectedEncounterView,
  type TurnStepOutcome,
} from "./combat";

export {
  BestiaryImportError,
  SRD_BESTIARY_PRESETS,
  parseBestiaryFromJson,
  serializeBestiaryToJson,
} from "./bestiary55e";






export {
  GM_ONLY_DENIED_MESSAGE,
  NOT_OWNER_DENIED_MESSAGE,
  canPerform,
  checkPermission,
  collectOwnedCharacterIds,
  filterCharactersForViewer,
  ownsToken,
  type CharacterViewer,
  type PermissionAction,
  type PermissionActionKind,
  type PermissionContext,
  type PermissionDecision,
  type TokenPermissionRef,
} from "./permissions";

export {
  isTokenHidden,
  mergeHiddenTokens,
  projectEncounterForPlayers,
  projectSceneForPlayers,
  splitHiddenTemplates,
  splitHiddenTokens,
  type SplitSceneTokens,
  type SplitTemplates,
} from "./secrecy";
