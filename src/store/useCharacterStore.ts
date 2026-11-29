import { create } from "zustand";
import {
  ABILITIES_PT_BR,
  SKILLS_PT_BR,
  applyDamage,
  applyFullLongRestToSheet,
  applyHealing,
  applyShortRest,
  applyTempHp,
  buildWeaponAttackStats,
  calculateInitiativeBonus,
  calculateSavingThrowBonus,
  calculateSkillBonus,
  calculateSpellcastingStats,
  createBlankCharacterSheet,
  createFreshActionEconomy,
  getAbilityModifier,
  getInitiativeModifiersFromConditions,
  parseCharacterSheetFromJson,
  performD20Test,
  rollDice,
} from "@/engine";
import {
  loadCampaignCharacters,
  loadTabActiveCharacterId,
  saveCampaignCharacters,
  saveTabActiveCharacterId,
} from "@/lib/realtime";
import {
  deleteCharacterFromSupabase,
  insertCharacterToSupabase,
  setCharacterOwnerRemote,
  updateCharacterInSupabase,
} from "@/lib/supabase";
import type {
  AbilityKey,
  ActionEconomyState,
  CampaignCharacter,
  CharacterSheetData,
  CharacterWeapon,
  PreparedSpell,
  RollMode,
  RollVisibility,
  SkillKey,
} from "@/types";
import { useCombatStore } from "./useCombatStore";
import {
  broadcastCharacterDeleteToRoom,
  broadcastCharacterUpsertToRoom,
  registerRoomCharacterSyncHooks,
  useRoomStore,
} from "./useRoomStore";
import { useSceneStore } from "./useSceneStore";
import { guardAction, isSupabaseSession } from "./roleGuard";

export interface CharacterWriteOptions {
  /** A ação chamadora já autorizou (efeito colateral, ex.: avanço de turno). */
  trusted?: boolean;
  /** Não grava no Supabase (o servidor já gravou via RPC). */
  skipRemote?: boolean;
}

/** Usar/editar um personagem: Mestre ou dono da ficha. */
function canUseCharacter(characterId: string): boolean {
  return guardAction({ kind: "edit_character", characterId });
}

export interface CharacterStoreState {
  campaignId: string | null;
  characters: CampaignCharacter[];
  activeCharacterId: string | null;
  isSheetOpen: boolean;
  sheetRollMode: RollMode;

  initCampaignCharacters: (campaignId: string) => void;
  setActiveCharacter: (characterId: string) => void;
  openSheet: (characterId?: string) => void;
  closeSheet: () => void;
  setSheetRollMode: (mode: RollMode) => void;

  updateCharacterSheet: (
    characterId: string,
    updater: (prev: CharacterSheetData) => CharacterSheetData,
    options?: CharacterWriteOptions,
  ) => CampaignCharacter | null;
  createNewCharacter: (overrides?: Partial<CharacterSheetData>) => CampaignCharacter;
  importCharacterJson: (jsonText: string) => CampaignCharacter;
  deleteCharacter: (characterId: string) => void;
  /**
   * Mestre entrega a ficha a um membro (`null` = sem dono). Só no modo
   * Supabase (no demo local as fichas sem dono já são jogáveis por todos).
   */
  setCharacterOwner: (
    characterId: string,
    memberId: string | null,
  ) => Promise<boolean>;

  // Ações de Jogo integradas ao Chat e ao Mapa Tático
  rollAbilityCheck: (characterId: string, ability: AbilityKey) => void;
  rollSavingThrow: (
    characterId: string,
    ability: AbilityKey,
    targetDc?: number,
    customLabel?: string,
  ) => void;
  rollConcentrationSave: (
    characterId: string,
    dc: number,
    spellName?: string,
  ) => void;
  rollSkillCheck: (
    characterId: string,
    skill: SkillKey,
    visibility?: RollVisibility,
  ) => void;
  rollInitiative: (characterId: string) => void;
  rollWeaponAttack: (characterId: string, weapon: CharacterWeapon) => void;
  castPreparedSpell: (characterId: string, spell: PreparedSpell) => void;
  drinkHealingPotionBonusAction: (characterId: string) => void;

  // PV, Concentração e Descansos
  inflictDamageToCharacter: (characterId: string, amount: number) => void;
  healCharacter: (characterId: string, amount: number) => void;
  grantTempHpToCharacter: (characterId: string, amount: number) => void;
  takeShortRest: (characterId: string, diceToSpend: number) => void;
  takeLongRest: (characterId: string) => void;

  // Economia de Ação do Turno
  toggleActionSlot: (
    characterId: string,
    slot: keyof ActionEconomyState,
  ) => void;
  resetTurnEconomy: (characterId: string) => void;
}

/**
 * Supabase: notifica os pares só depois da escrita no banco (eles relêem a
 * ficha). Demo: na hora, como antes (a escrita remota não existe).
 */
function notifyAfterWrite(write: Promise<void>, notifyPeers: () => void): void {
  if (!isSupabaseSession()) {
    void write;
    notifyPeers();
    return;
  }
  void write.then(notifyPeers);
}

export const useCharacterStore = create<CharacterStoreState>((set, get) => ({
  campaignId: null,
  characters: [],
  activeCharacterId: null,
  isSheetOpen: false,
  sheetRollMode: "normal",

  initCampaignCharacters: (campaignId: string) => {
    const loaded = loadCampaignCharacters(campaignId);
    const savedTabCharId = loadTabActiveCharacterId(campaignId);
    const validActive =
      loaded.find((c) => c.id === savedTabCharId)?.id ?? loaded[0]?.id ?? null;

    if (validActive) {
      saveTabActiveCharacterId(campaignId, validActive);
    }

    set({
      campaignId,
      characters: loaded,
      activeCharacterId: validActive,
    });
  },

  setActiveCharacter: (characterId: string) => {
    const { campaignId } = get();
    if (campaignId) {
      saveTabActiveCharacterId(campaignId, characterId);
    }
    set({ activeCharacterId: characterId });
  },

  openSheet: (characterId?: string) => {
    if (characterId) {
      get().setActiveCharacter(characterId);
    }
    set({ isSheetOpen: true });
  },

  closeSheet: () => set({ isSheetOpen: false }),

  setSheetRollMode: (sheetRollMode: RollMode) => set({ sheetRollMode }),

  updateCharacterSheet: (characterId, updater, options = {}) => {
    const { campaignId, characters } = get();
    if (!campaignId) {
      return null;
    }
    if (!options.trusted && !canUseCharacter(characterId)) {
      return null;
    }

    const previousRecord = characters.find((c) => c.id === characterId) ?? null;
    if (!previousRecord) {
      return null;
    }

    const nextSheet = updater(previousRecord.sheet);
    const updatedRecord: CampaignCharacter = {
      ...previousRecord,
      sheet: nextSheet,
      updatedAt: new Date().toISOString(),
    };

    const nextList = characters.map((char) =>
      char.id === characterId ? updatedRecord : char,
    );

    saveCampaignCharacters(campaignId, nextList);
    set({ characters: nextList });
    if (options.skipRemote) {
      broadcastCharacterUpsertToRoom(updatedRecord);
    } else {
      notifyAfterWrite(updateCharacterInSupabase(updatedRecord), () =>
        broadcastCharacterUpsertToRoom(updatedRecord),
      );
    }

    // Se o estado de Concentração mudou (ex.: desmarcou manualmente, falhou save ou caiu a 0 PV),
    // sincroniza o token e remove automaticamente qualquer template acoplado à concentração!
    if (previousRecord.sheet.isConcentrating !== nextSheet.isConcentrating) {
      useSceneStore
        .getState()
        .syncCharacterConcentrationOnScene(
          characterId,
          nextSheet.isConcentrating,
        );
    }

    return updatedRecord;
  },

  createNewCharacter: (overrides) => {
    const { campaignId, characters } = get();
    const targetCampaign = campaignId ?? "mesa-demo-55e";
    const self = useRoomStore.getState().self;

    const created: CampaignCharacter = {
      id: crypto.randomUUID(),
      campaignId: targetCampaign,
      ownerMemberId: self?.memberId ?? null,
      sheet: createBlankCharacterSheet(overrides),
      updatedAt: new Date().toISOString(),
    };

    const nextList = [...characters, created];
    saveCampaignCharacters(targetCampaign, nextList);
    saveTabActiveCharacterId(targetCampaign, created.id);
    set({
      characters: nextList,
      activeCharacterId: created.id,
      isSheetOpen: true,
    });
    notifyAfterWrite(insertCharacterToSupabase(created), () =>
      broadcastCharacterUpsertToRoom(created),
    );
    return created;
  },

  importCharacterJson: (jsonText: string) => {
    const parsedSheet = parseCharacterSheetFromJson(jsonText);
    return get().createNewCharacter(parsedSheet);
  },

  deleteCharacter: (characterId: string) => {
    const { campaignId, characters, activeCharacterId } = get();
    if (!campaignId || characters.length <= 1) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    const nextList = characters.filter((c) => c.id !== characterId);
    const nextActive =
      activeCharacterId === characterId
        ? (nextList[0]?.id ?? null)
        : activeCharacterId;

    saveCampaignCharacters(campaignId, nextList);
    if (nextActive) {
      saveTabActiveCharacterId(campaignId, nextActive);
    }
    set({ characters: nextList, activeCharacterId: nextActive });
    notifyAfterWrite(deleteCharacterFromSupabase(characterId), () =>
      broadcastCharacterDeleteToRoom(characterId),
    );
  },

  setCharacterOwner: async (characterId, memberId) => {
    if (!isSupabaseSession()) {
      return false;
    }
    if (!guardAction({ kind: "assign_character_owner" })) {
      return false;
    }
    const result = await setCharacterOwnerRemote(characterId, memberId);
    if (!result.ok) {
      useRoomStore.getState().pushNotice(result.error);
      return false;
    }
    const ownerMemberId = result.data.ownerMemberId;
    let updated: CampaignCharacter | null = null;
    set((state) => {
      const nextList = state.characters.map((c) => {
        if (c.id !== characterId) {
          return c;
        }
        updated = { ...c, ownerMemberId, updatedAt: result.data.updatedAt };
        return updated;
      });
      if (state.campaignId) {
        saveCampaignCharacters(state.campaignId, nextList);
      }
      return { characters: nextList };
    });
    if (updated) {
      broadcastCharacterUpsertToRoom(updated);
    }
    useSceneStore
      .getState()
      .syncCharacterOwnerOnTokens(characterId, ownerMemberId);
    return true;
  },

  rollAbilityCheck: (characterId, ability) => {
    const { characters, sheetRollMode } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    const mod = getAbilityModifier(char.sheet.abilityScores[ability]);
    const meta = ABILITIES_PT_BR[ability];
    const test = performD20Test({
      kind: "ability_check",
      abilityModifier: mod,
      exhaustion: char.sheet.exhaustion,
      advantageCount: sheetRollMode === "advantage" ? 1 : 0,
      disadvantageCount: sheetRollMode === "disadvantage" ? 1 : 0,
    });

    useRoomStore.getState().sendRoll({
      expression: test.roll.expression,
      visibility: "public",
      authorOverrideName: char.sheet.name,
      characterId: char.id,
      flavor: `Teste de ${meta.name} (${meta.abbr})`,
      precomputedRoll: test.roll,
      d20Test: {
        kind: "ability_check",
        rollMode: test.rollMode,
        exhaustion: test.exhaustion,
        exhaustionPenalty: test.exhaustionPenalty,
      },
    });
  },

  rollSavingThrow: (characterId, ability, targetDc, customLabel) => {
    const { characters, sheetRollMode } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    const bonus = calculateSavingThrowBonus(char.sheet, ability);
    const meta = ABILITIES_PT_BR[ability];
    const test = performD20Test({
      kind: "saving_throw",
      abilityModifier: bonus,
      exhaustion: char.sheet.exhaustion,
      advantageCount: sheetRollMode === "advantage" ? 1 : 0,
      disadvantageCount: sheetRollMode === "disadvantage" ? 1 : 0,
      target: targetDc,
    });

    useRoomStore.getState().sendRoll({
      expression: test.roll.expression,
      visibility: "public",
      authorOverrideName: char.sheet.name,
      characterId: char.id,
      flavor: customLabel ?? `Salvaguarda de ${meta.name} (${meta.abbr})`,
      precomputedRoll: test.roll,
      d20Test: {
        kind: "saving_throw",
        rollMode: test.rollMode,
        exhaustion: test.exhaustion,
        exhaustionPenalty: test.exhaustionPenalty,
        ...(targetDc !== undefined ? { target: targetDc } : {}),
        ...(test.succeeded !== undefined ? { succeeded: test.succeeded } : {}),
      },
    });
  },

  rollConcentrationSave: (characterId, dc, spellName) => {
    const { characters, sheetRollMode } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    const bonus = calculateSavingThrowBonus(char.sheet, "con");
    const test = performD20Test({
      kind: "saving_throw",
      abilityModifier: bonus,
      exhaustion: char.sheet.exhaustion,
      advantageCount: sheetRollMode === "advantage" ? 1 : 0,
      disadvantageCount: sheetRollMode === "disadvantage" ? 1 : 0,
      target: dc,
    });

    const outcomeTag = test.succeeded
      ? "Concentração Mantida!"
      : "Concentração Perdida!";
    const label = spellName
      ? `Concentração (${spellName} · CD ${dc}) — ${outcomeTag}`
      : `Salvaguarda de Concentração (CD ${dc}) — ${outcomeTag}`;

    useRoomStore.getState().sendRoll({
      expression: test.roll.expression,
      visibility: "public",
      authorOverrideName: char.sheet.name,
      characterId: char.id,
      flavor: label,
      precomputedRoll: test.roll,
      d20Test: {
        kind: "saving_throw",
        rollMode: test.rollMode,
        exhaustion: test.exhaustion,
        exhaustionPenalty: test.exhaustionPenalty,
        target: dc,
        succeeded: test.succeeded,
      },
    });

    if (test.succeeded === false) {
      get().updateCharacterSheet(characterId, (prev) => ({
        ...prev,
        isConcentrating: false,
        concentratingSpellName: undefined,
      }));
    }
  },

  rollSkillCheck: (characterId, skill, visibility = "public") => {
    const { characters, sheetRollMode } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    const rank = char.sheet.skills[skill] ?? "none";
    const bonus = calculateSkillBonus({
      skill,
      abilityScores: char.sheet.abilityScores,
      level: char.sheet.level,
      rank,
    });

    const meta = SKILLS_PT_BR[skill];
    const test = performD20Test({
      kind: "ability_check",
      abilityModifier: bonus,
      exhaustion: char.sheet.exhaustion,
      advantageCount: sheetRollMode === "advantage" ? 1 : 0,
      disadvantageCount: sheetRollMode === "disadvantage" ? 1 : 0,
    });

    useRoomStore.getState().sendRoll({
      expression: test.roll.expression,
      visibility,
      authorOverrideName: char.sheet.name,
      characterId: char.id,
      flavor: `Perícia · ${meta.name}`,
      precomputedRoll: test.roll,
      d20Test: {
        kind: "ability_check",
        rollMode: test.rollMode,
        exhaustion: test.exhaustion,
        exhaustionPenalty: test.exhaustionPenalty,
      },
    });
  },

  rollInitiative: (characterId) => {
    const { characters, sheetRollMode } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    // Garante vínculo com o token na cena ativa (criando se houver cena ativa e ainda não existir)
    const sceneStore = useSceneStore.getState();
    const activeScene = sceneStore.scenes.find(
      (s) => s.id === sceneStore.activeSceneId,
    );
    const linkedToken = activeScene
      ? (activeScene.tokensState.tokens.find(
          (t) => t.characterId === characterId,
        ) ?? sceneStore.addTokenFromCharacter(char))
      : null;

    const condMods = getInitiativeModifiersFromConditions(
      linkedToken?.conditions ?? [],
    );

    const initBonus = calculateInitiativeBonus(char.sheet);
    const test = performD20Test({
      kind: "ability_check",
      abilityModifier: initBonus,
      exhaustion: char.sheet.exhaustion,
      advantageCount:
        (sheetRollMode === "advantage" ? 1 : 0) + condMods.advantageCount,
      disadvantageCount:
        (sheetRollMode === "disadvantage" ? 1 : 0) + condMods.disadvantageCount,
    });

    useRoomStore.getState().sendRoll({
      expression: test.roll.expression,
      visibility: "public",
      authorOverrideName: char.sheet.name,
      characterId: char.id,
      flavor: "Iniciativa",
      precomputedRoll: test.roll,
      d20Test: {
        kind: "ability_check",
        rollMode: test.rollMode,
        exhaustion: test.exhaustion,
        exhaustionPenalty: test.exhaustionPenalty,
      },
    });

    // Registra/atualiza automaticamente no Contador de Iniciativa (Turn Order) e abre o painel!
    useCombatStore.getState().upsertCharacterInitiative({
      character: char,
      initiativeTotal: test.total,
      tokenId: linkedToken?.id ?? null,
    });
  },

  rollWeaponAttack: (characterId, weapon) => {
    const { characters, sheetRollMode } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    const stats = buildWeaponAttackStats(char.sheet, weapon);
    const test = performD20Test({
      kind: "attack",
      abilityModifier: stats.abilityModifier,
      proficiencyBonus: stats.proficiencyBonus,
      flatBonus: stats.magicBonus,
      exhaustion: char.sheet.exhaustion,
      advantageCount: sheetRollMode === "advantage" ? 1 : 0,
      disadvantageCount: sheetRollMode === "disadvantage" ? 1 : 0,
    });

    useRoomStore.getState().sendRoll({
      expression: test.roll.expression,
      visibility: "public",
      authorOverrideName: char.sheet.name,
      characterId: char.id,
      flavor: `${weapon.name} · Ataque`,
      weaponMastery: weapon.weaponMastery,
      damageFormula: stats.resolvedDamageFormula,
      precomputedRoll: test.roll,
      d20Test: {
        kind: "attack",
        rollMode: test.rollMode,
        exhaustion: test.exhaustion,
        exhaustionPenalty: test.exhaustionPenalty,
      },
    });

    // Marca automaticamente Economia de Ação (`Nick` ou `Ação`)
    get().updateCharacterSheet(characterId, (prev) => ({
      ...prev,
      actionEconomy: weapon.isNickWeapon
        ? { ...prev.actionEconomy, nickUsed: true }
        : { ...prev.actionEconomy, actionUsed: true },
    }));
  },

  castPreparedSpell: (characterId, spell) => {
    const { characters, sheetRollMode } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    // Se iniciar uma nova magia de concentração, limpa eventuais templates da concentração anterior
    if (spell.concentration && char.sheet.isConcentrating) {
      useSceneStore
        .getState()
        .syncCharacterConcentrationOnScene(characterId, false);
    }

    const spellStats = calculateSpellcastingStats(char.sheet);
    const spellCircle = spell.level;

    // Gasta espaço de magia se for de 1º a 9º círculo e marca Concentração se exigido
    const updatedChar = get().updateCharacterSheet(characterId, (prev) => {
      const nextSlots = { ...prev.spellcasting.slots };
      if (spellCircle !== 0) {
        const currentPool = nextSlots[spellCircle];
        if (currentPool && currentPool.used < currentPool.max) {
          nextSlots[spellCircle] = {
            ...currentPool,
            used: currentPool.used + 1,
          };
        }
      }

      return {
        ...prev,
        isConcentrating: spell.concentration ? true : prev.isConcentrating,
        concentratingSpellName: spell.concentration
          ? spell.name
          : prev.concentratingSpellName,
        actionEconomy: {
          ...prev.actionEconomy,
          actionUsed:
            spell.name === "Palavra Curativa"
              ? prev.actionEconomy.actionUsed
              : true,
          bonusActionUsed:
            spell.name === "Palavra Curativa"
              ? true
              : prev.actionEconomy.bonusActionUsed,
        },
        spellcasting: {
          ...prev.spellcasting,
          slots: nextSlots,
        },
      };
    });

    // Sincroniza flag de concentração no token caso tenha acabado de ligar concentração
    if (spell.concentration) {
      useSceneStore
        .getState()
        .syncCharacterConcentrationOnScene(characterId, true);
    }

    // Automação espacial de magias de área no grid (Emanation acoplada ou Template armado)
    if (spell.areaTemplate) {
      const sceneStore = useSceneStore.getState();
      if (spell.areaTemplate.kind === "Emanation") {
        const effectiveChar = updatedChar ?? char;
        const activeScene = sceneStore.scenes.find(
          (s) => s.id === sceneStore.activeSceneId,
        );
        const targetToken = activeScene
          ? (activeScene.tokensState.tokens.find(
              (t) => t.characterId === characterId,
            ) ?? sceneStore.addTokenFromCharacter(effectiveChar))
          : null;

        if (targetToken) {
          sceneStore.attachEmanationToToken(
            targetToken.id,
            spell.areaTemplate.sizeFeet,
            `${spell.name} (Emanation)`,
            spell.areaTemplate.color ?? "#f59e0b",
            {
              casterCharacterId: characterId,
              concentrationLinked: spell.concentration,
              replaceCasterConcentration: true,
            },
          );
        }
      } else {
        sceneStore.armSpellAreaTemplate({
          spellName: spell.name,
          kind: spell.areaTemplate.kind,
          sizeFeet: spell.areaTemplate.sizeFeet,
          color: spell.areaTemplate.color,
          casterCharacterId: characterId,
          concentrationLinked: spell.concentration,
        });
        if (get().isSheetOpen) {
          set({ isSheetOpen: false });
        }
      }
    }

    if (spell.isAttackRoll && spellStats) {
      const test = performD20Test({
        kind: "attack",
        abilityModifier: spellStats.attackBonus,
        exhaustion: char.sheet.exhaustion,
        advantageCount: sheetRollMode === "advantage" ? 1 : 0,
        disadvantageCount: sheetRollMode === "disadvantage" ? 1 : 0,
      });

      useRoomStore.getState().sendRoll({
        expression: test.roll.expression,
        visibility: "public",
        authorOverrideName: char.sheet.name,
      characterId: char.id,
        flavor: `${spell.name} · Ataque Mágico`,
        damageFormula: spell.damageFormula,
        precomputedRoll: test.roll,
        d20Test: {
          kind: "attack",
          rollMode: test.rollMode,
          exhaustion: test.exhaustion,
          exhaustionPenalty: test.exhaustionPenalty,
        },
      });
      return;
    }

    if (spell.damageFormula) {
      const saveInfo =
        spell.saveAbility && spellStats
          ? ` (Salvaguarda ${ABILITIES_PT_BR[spell.saveAbility].abbr} CD ${spellStats.saveDc})`
          : "";

      useRoomStore.getState().sendRoll({
        expression: spell.damageFormula,
        visibility: "public",
        authorOverrideName: char.sheet.name,
      characterId: char.id,
        flavor: `${spell.name}${saveInfo}`,
      });
      return;
    }

    useRoomStore
      .getState()
      .sendChatMessage(
        `${char.sheet.name} conjura ${spell.name}${spell.concentration ? " [Concentração ativa]" : ""}. ${spell.summaryPtBr ?? ""}`,
        "public",
      );
  },

  drinkHealingPotionBonusAction: (characterId) => {
    const { characters } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    const potionRoll = rollDice("2d4 + 2");
    get().updateCharacterSheet(characterId, (prev) => {
      const healed = applyHealing(
        {
          hpCurrent: prev.hpCurrent,
          hpMax: prev.hpMax,
          hpTemp: prev.hpTemp,
        },
        potionRoll.total,
      );
      return {
        ...prev,
        hpCurrent: healed.hpCurrent,
        actionEconomy: {
          ...prev.actionEconomy,
          bonusActionUsed: true,
        },
      };
    });

    useRoomStore.getState().sendRoll({
      expression: potionRoll.expression,
      visibility: "public",
      authorOverrideName: char.sheet.name,
      characterId: char.id,
      flavor: "Poção de Cura (Ação Bônus · Regra 2024)",
      precomputedRoll: potionRoll,
    });
  },

  inflictDamageToCharacter: (characterId, amount) => {
    if (amount <= 0) {
      return;
    }
    const { characters } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    const dmgResult = applyDamage(
      {
        hpCurrent: char.sheet.hpCurrent,
        hpMax: char.sheet.hpMax,
        hpTemp: char.sheet.hpTemp,
      },
      amount,
      { isConcentrating: char.sheet.isConcentrating },
    );

    const spellBeingConcentrated = char.sheet.concentratingSpellName;

    get().updateCharacterSheet(characterId, (prev) => ({
      ...prev,
      hpCurrent: dmgResult.hpCurrent,
      hpTemp: dmgResult.hpTemp,
      // Se caiu a 0 PV, perde concentração imediatamente (e updateCharacterSheet remove templates acoplados)
      isConcentrating: dmgResult.droppedToZeroHp ? false : prev.isConcentrating,
      concentratingSpellName: dmgResult.droppedToZeroHp
        ? undefined
        : prev.concentratingSpellName,
    }));

    if (dmgResult.droppedToZeroHp && char.sheet.isConcentrating) {
      useRoomStore
        .getState()
        .sendChatMessage(
          `⚠️ ${char.sheet.name} sofreu ${amount} de dano, caiu a 0 PV e perdeu automaticamente a Concentração${spellBeingConcentrated ? ` em ${spellBeingConcentrated}` : ""}!`,
          "public",
        );
      return;
    }

    if (
      dmgResult.concentrationSaveRequired &&
      dmgResult.concentrationDc !== null
    ) {
      useRoomStore.getState().sendChatMessage(
        `⚡ ${char.sheet.name} sofreu ${amount} de dano enquanto mantém Concentração${spellBeingConcentrated ? ` (${spellBeingConcentrated})` : ""}. Exige Salvaguarda de Constituição CD ${dmgResult.concentrationDc}!`,
        "public",
        {
          concentrationPrompt: {
            characterId: char.id,
            characterName: char.sheet.name,
            dc: dmgResult.concentrationDc,
            spellName: spellBeingConcentrated,
          },
        },
      );
    }
  },

  healCharacter: (characterId, amount) => {
    if (!canUseCharacter(characterId)) {
      return;
    }
    if (amount <= 0) {
      return;
    }
    get().updateCharacterSheet(characterId, (prev) => {
      const healed = applyHealing(
        { hpCurrent: prev.hpCurrent, hpMax: prev.hpMax, hpTemp: prev.hpTemp },
        amount,
      );
      return {
        ...prev,
        hpCurrent: healed.hpCurrent,
        deathSaves:
          healed.hpCurrent > 0 ? { successes: 0, failures: 0 } : prev.deathSaves,
      };
    });
  },

  grantTempHpToCharacter: (characterId, amount) => {
    if (!canUseCharacter(characterId)) {
      return;
    }
    if (amount <= 0) {
      return;
    }
    get().updateCharacterSheet(characterId, (prev) => ({
      ...prev,
      hpTemp: applyTempHp(prev.hpTemp, amount),
    }));
  },

  takeShortRest: (characterId, diceToSpend) => {
    const { characters } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char || diceToSpend <= 0) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    const conMod = getAbilityModifier(char.sheet.abilityScores.con);
    const beforeHp = char.sheet.hpCurrent;
    const restedCore = applyShortRest(
      {
        hpCurrent: char.sheet.hpCurrent,
        hpMax: char.sheet.hpMax,
        hpTemp: char.sheet.hpTemp,
        hitDiceRemaining: char.sheet.hitDiceRemaining,
        hitDiceMax: char.sheet.hitDiceMax,
        exhaustion: char.sheet.exhaustion,
      },
      {
        diceToSpend,
        hitDieSides: char.sheet.hitDieSides,
        conModifier: conMod,
      },
    );

    const actualSpent =
      char.sheet.hitDiceRemaining - restedCore.hitDiceRemaining;
    const gainedHp = restedCore.hpCurrent - beforeHp;

    get().updateCharacterSheet(characterId, (prev) => ({
      ...prev,
      hpCurrent: restedCore.hpCurrent,
      hitDiceRemaining: restedCore.hitDiceRemaining,
      actionEconomy: createFreshActionEconomy(),
    }));

    useRoomStore
      .getState()
      .sendChatMessage(
        `⛺ ${char.sheet.name} realizou um Descanso Curto (gastou ${actualSpent}d${char.sheet.hitDieSides} Dados de Vida e recuperou +${gainedHp} PV -> ${restedCore.hpCurrent}/${restedCore.hpMax} PV).`,
        "public",
      );
  },

  takeLongRest: (characterId) => {
    const { characters } = get();
    const char = characters.find((c) => c.id === characterId);
    if (!char) {
      return;
    }
    if (!canUseCharacter(characterId)) {
      return;
    }

    const updated = get().updateCharacterSheet(characterId, (prev) =>
      applyFullLongRestToSheet(prev),
    );

    if (updated) {
      useRoomStore
        .getState()
        .sendChatMessage(
          `🌙 ${updated.sheet.name} concluiu um Descanso Longo (2024): PV restaurados (${updated.sheet.hpCurrent}/${updated.sheet.hpMax}), 100% dos Dados de Vida recuperados (${updated.sheet.hitDiceRemaining}/${updated.sheet.hitDiceMax}), slots restaurados e Exaustão atual: ${updated.sheet.exhaustion}.`,
          "public",
        );
    }
  },

  toggleActionSlot: (characterId, slot) => {
    if (!canUseCharacter(characterId)) {
      return;
    }
    get().updateCharacterSheet(characterId, (prev) => ({
      ...prev,
      actionEconomy: {
        ...prev.actionEconomy,
        [slot]: !prev.actionEconomy[slot],
      },
    }));
  },

  resetTurnEconomy: (characterId) => {
    if (!canUseCharacter(characterId)) {
      return;
    }
    get().updateCharacterSheet(characterId, (prev) => ({
      ...prev,
      actionEconomy: createFreshActionEconomy(),
    }));
  },
}));

// Registra hooks de sincronização em tempo real entre abas / Supabase
registerRoomCharacterSyncHooks({
  onInspirationConsumed: (characterId) => {
    // Reflete localmente o que o servidor já gravou (sem regravar) e avisa os pares.
    useCharacterStore.getState().updateCharacterSheet(
      characterId,
      (prev) => ({ ...prev, heroicInspiration: false }),
      { trusted: true, skipRemote: true },
    );
  },
  onRemoteCharacterUpsert: (incoming) => {
    useCharacterStore.setState((state) => {
      if (state.campaignId !== incoming.campaignId) {
        return state;
      }
      const exists = state.characters.some((c) => c.id === incoming.id);
      const nextList = exists
        ? state.characters.map((c) => (c.id === incoming.id ? incoming : c))
        : [...state.characters, incoming];
      saveCampaignCharacters(incoming.campaignId, nextList);
      return { characters: nextList };
    });
  },
  onRemoteCharacterDelete: (characterId) => {
    useCharacterStore.setState((state) => {
      if (!state.campaignId) {
        return state;
      }
      const nextList = state.characters.filter((c) => c.id !== characterId);
      saveCampaignCharacters(state.campaignId, nextList);
      const nextActive =
        state.activeCharacterId === characterId
          ? (nextList[0]?.id ?? null)
          : state.activeCharacterId;
      return { characters: nextList, activeCharacterId: nextActive };
    });
  },
  getCharactersSnapshot: () => useCharacterStore.getState().characters,
  onApplyCharactersSnapshot: (campaignId, characters) => {
    saveCampaignCharacters(campaignId, characters);
    useCharacterStore.setState((state) => {
      if (state.campaignId && state.campaignId !== campaignId) {
        return state;
      }
      const savedTabCharId = loadTabActiveCharacterId(campaignId);
      const nextActive =
        characters.find((c) => c.id === state.activeCharacterId)?.id ??
        characters.find((c) => c.id === savedTabCharId)?.id ??
        characters[0]?.id ??
        null;
      if (nextActive) {
        saveTabActiveCharacterId(campaignId, nextActive);
      }
      return {
        campaignId,
        characters,
        activeCharacterId: nextActive,
      };
    });
  },
});
