import { create } from "zustand";
import {
  CONDITIONS_55E,
  advanceCombatTurn,
  applyDamage,
  applyHealing,
  applyTempHp,
  calculateInitiativeBonus,
  GM_ONLY_DENIED_MESSAGE,
  conditionBreaksConcentration,
  createFreshActionEconomy,
  getAbilityModifier,
  getInitiativeModifiersFromConditions,
  parseBestiaryFromJson,
  performD20Test,
  rewindCombatTurn,
  sortCombatantsByInitiative,
} from "@/engine";
import {
  loadCampaignBestiary,
  loadCampaignEncounter,
  loadCampaignGmNotes,
  loadCampaignHandouts,
  saveCampaignBestiary,
  saveCampaignEncounter,
  saveCampaignGmNotes,
  saveCampaignHandouts,
} from "@/lib/realtime";
import {
  endOwnTurnRemote,
  saveGmEncounterRemote,
  upsertOwnInitiativeRemote,
} from "@/lib/supabase";
import type {
  ActiveCondition,
  CampaignCharacter,
  CampaignHandout,
  CombatEncounterState,
  CombatantEntry,
  ConditionKey,
  MonsterAttackAction,
  MonsterStatBlock,
  RollVisibility,
} from "@/types";
import { useCharacterStore } from "./useCharacterStore";
import {
  broadcastCombatUpdateToRoom,
  broadcastHandoutShareToRoom,
  registerRoomCombatSyncHooks,
  useRoomStore,
} from "./useRoomStore";
import { useSceneStore } from "./useSceneStore";
import {
  currentRole,
  guardAction,
  isAllowed,
  isSupabaseSession,
} from "./roleGuard";

export interface CombatStoreState {
  campaignId: string | null;
  encounter: CombatEncounterState;
  isTurnOrderOpen: boolean;
  bestiary: MonsterStatBlock[];
  gmNotes: string;
  handouts: CampaignHandout[];
  activeSharedHandout: CampaignHandout | null;
  isGmScreenOpen: boolean;

  initCampaignCombat: (campaignId: string) => void;
  openGmScreen: () => void;
  closeGmScreen: () => void;
  openTurnOrder: () => void;
  closeTurnOrder: () => void;
  toggleTurnOrder: () => void;

  // Controle de Encontro e Iniciativa
  startEncounterFromActiveScene: () => void;
  endEncounter: () => void;
  addTokenToEncounter: (tokenId: string) => void;
  upsertCharacterInitiative: (params: {
    character: CampaignCharacter;
    initiativeTotal: number;
    tokenId: string | null;
  }) => void;
  setCombatantInitiative: (combatantId: string, newTotal: number) => void;
  removeCombatant: (combatantId: string) => void;
  rollCombatantInitiative: (combatantId: string) => void;
  rollAllMonstersInitiative: () => void;
  nextTurn: () => void;
  previousTurn: () => void;

  // Dano, Cura, PV Temp (1 ou múltiplos alvos) e Condições 5.5e
  applyBatchVitalChange: (
    tokenIds: readonly string[],
    mode: "damage" | "heal" | "temp",
    amount: number,
  ) => void;
  upsertTokenCondition: (
    tokenId: string,
    key: ConditionKey,
    remainingRounds: number | null,
  ) => void;
  removeTokenCondition: (tokenId: string, key: ConditionKey) => void;

  // Escudo do Mestre: Bestiário SRD, Notas Secretas e Handouts
  spawnMonsterToActiveScene: (
    monster: MonsterStatBlock,
    options?: { hiddenFromPlayers?: boolean },
  ) => void;
  rollMonsterAttack: (
    monster: MonsterStatBlock,
    attack: MonsterAttackAction,
    visibility: RollVisibility,
  ) => void;
  addCustomMonster: (monster: Omit<MonsterStatBlock, "id">) => MonsterStatBlock;
  importBestiaryJson: (jsonText: string) => MonsterStatBlock[];
  deleteMonsterFromBestiary: (monsterId: string) => void;

  setGmNotes: (notes: string) => void;
  createAndShareHandout: (params: {
    title: string;
    content: string;
    imageUrl: string | null;
    shareNow: boolean;
  }) => CampaignHandout;
  shareExistingHandout: (handoutId: string) => void;
  dismissHandoutLocal: () => void;
  closeHandoutForEveryone: () => void;
}

/**
 * Grava e propaga o encontro (caminho do Mestre).
 * No Supabase, grava o encontro completo + projeção via `gm_save_encounter` e só
 * então avisa os pares (outros Mestres relêem do banco ao receber o aviso).
 */
function persistAndSyncEncounter(
  campaignId: string | null,
  encounter: CombatEncounterState,
): void {
  if (campaignId) {
    saveCampaignEncounter(campaignId, encounter);
  }
  if (campaignId && isSupabaseSession()) {
    void saveGmEncounterRemote(campaignId, encounter).then((res) => {
      if (!res.ok) {
        useRoomStore.getState().pushNotice(res.error);
        return;
      }
      broadcastCombatUpdateToRoom(encounter);
    });
    return;
  }
  broadcastCombatUpdateToRoom(encounter);
}

/** Jogador no Supabase: aplica o encontro visível devolvido por uma RPC. */
function applyPlayerEncounter(
  campaignId: string,
  encounter: CombatEncounterState,
): void {
  saveCampaignEncounter(campaignId, encounter);
  useCombatStore.setState({ encounter, isTurnOrderOpen: true });
  broadcastCombatUpdateToRoom(encounter);
}

function isPlayerOnServer(): boolean {
  return isSupabaseSession() && currentRole() !== "gm";
}

/** Ações do Escudo do Mestre que retornam valor: recusa lançando erro. */
function assertGmPrivateAccess(): void {
  if (!guardAction({ kind: "edit_gm_private" })) {
    throw new Error(GM_ONLY_DENIED_MESSAGE);
  }
}

/** Condições em tokens: exclusivas do Mestre. */
function guardTokenConditions(tokenId: string): boolean {
  const sceneState = useSceneStore.getState();
  const tok = sceneState.scenes
    .find((s) => s.id === sceneState.activeSceneId)
    ?.tokensState.tokens.find((t) => t.id === tokenId);
  return guardAction({
    kind: "edit_token_conditions",
    token: tok ?? { characterId: null, ownerMemberId: null },
  });
}

/** Iniciativa de um combatente: Mestre sempre; jogador só a do próprio personagem. */
function guardCombatantInitiative(target: CombatantEntry): boolean {
  if (!target.characterId) {
    return guardAction({ kind: "manage_encounter" });
  }
  return guardAction({
    kind: "set_character_initiative",
    characterId: target.characterId,
  });
}

export const useCombatStore = create<CombatStoreState>((set, get) => ({
  campaignId: null,
  encounter: {
    active: false,
    sceneId: null,
    round: 1,
    activeTurnIndex: 0,
    combatants: [],
  },
  isTurnOrderOpen: false,
  bestiary: [],
  gmNotes: "",
  handouts: [],
  activeSharedHandout: null,
  isGmScreenOpen: false,

  initCampaignCombat: (campaignId: string) => {
    const loadedEncounter = loadCampaignEncounter(campaignId);
    set({
      campaignId,
      encounter: loadedEncounter,
      // A faixa de iniciativa no topo já mostra o combate; o gerenciador abre sob demanda
      isTurnOrderOpen: false,
      bestiary: loadCampaignBestiary(campaignId),
      gmNotes: loadCampaignGmNotes(campaignId),
      handouts: loadCampaignHandouts(campaignId),
      activeSharedHandout: null,
      isGmScreenOpen: false,
    });
  },

  openGmScreen: () => {
    if (isAllowed({ kind: "edit_gm_private" })) {
      set({ isGmScreenOpen: true });
    }
  },
  closeGmScreen: () => set({ isGmScreenOpen: false }),
  openTurnOrder: () => set({ isTurnOrderOpen: true }),
  closeTurnOrder: () => set({ isTurnOrderOpen: false }),
  toggleTurnOrder: () =>
    set((state) => ({ isTurnOrderOpen: !state.isTurnOrderOpen })),

  startEncounterFromActiveScene: () => {
    if (!guardAction({ kind: "manage_encounter" })) {
      return;
    }
    const { campaignId } = get();
    const sceneState = useSceneStore.getState();
    const activeScene = sceneState.scenes.find(
      (s) => s.id === sceneState.activeSceneId,
    );
    if (!activeScene) {
      return;
    }

    const characters = useCharacterStore.getState().characters;
    const charMap = new Map(characters.map((c) => [c.id, c]));

    const rawCombatants: CombatantEntry[] = activeScene.tokensState.tokens.map(
      (tok, idx) => {
        const linkedChar = tok.characterId
          ? charMap.get(tok.characterId)
          : undefined;
        const dexMod = linkedChar
          ? calculateInitiativeBonus(linkedChar.sheet)
          : 1;
        const conditions = [...(tok.conditions ?? [])];
        const initMods = getInitiativeModifiersFromConditions(conditions);
        const exhaustion = linkedChar
          ? linkedChar.sheet.exhaustion
          : tok.exhaustion;

        // Rola iniciativa automática para todos ao iniciar (jogadores podem rerrolar ou editar)
        const test = performD20Test({
          kind: "ability_check",
          abilityModifier: dexMod,
          exhaustion,
          advantageCount: initMods.advantageCount,
          disadvantageCount: initMods.disadvantageCount,
        });

        return {
          id: crypto.randomUUID(),
          tokenId: tok.id,
          characterId: tok.characterId ?? null,
          name: linkedChar ? linkedChar.sheet.name : tok.name,
          disposition: tok.disposition,
          initiativeTotal: test.total,
          dexModifier: dexMod,
          tieBreakerOrder: idx,
          conditions,
          hiddenFromPlayers: Boolean(tok.hiddenFromPlayers),
        };
      },
    );

    const sorted = sortCombatantsByInitiative(rawCombatants);
    const first = sorted[0];
    if (first?.characterId) {
      useCharacterStore.getState().resetTurnEconomy(first.characterId);
    }

    const nextEncounter: CombatEncounterState = {
      active: true,
      sceneId: activeScene.id,
      round: 1,
      activeTurnIndex: 0,
      combatants: sorted,
    };

    set({ encounter: nextEncounter });
    persistAndSyncEncounter(campaignId, nextEncounter);

    useRoomStore
      .getState()
      .sendChatMessage(
        `⚔️ Combate Iniciado em "${activeScene.name}" — Rodada 1!`,
        "public",
      );
  },

  endEncounter: () => {
    if (!guardAction({ kind: "manage_encounter" })) {
      return;
    }
    const { campaignId } = get();
    const ended: CombatEncounterState = {
      active: false,
      sceneId: null,
      round: 1,
      activeTurnIndex: 0,
      combatants: [],
    };
    set({ encounter: ended });
    persistAndSyncEncounter(campaignId, ended);
    useRoomStore
      .getState()
      .sendChatMessage("🏁 Encontro encerrado pelo Mestre.", "public");
  },

  addTokenToEncounter: (tokenId: string) => {
    if (!guardAction({ kind: "manage_encounter" })) {
      return;
    }
    const { campaignId, encounter } = get();
    if (encounter.combatants.some((c) => c.tokenId === tokenId)) {
      set({ isTurnOrderOpen: true });
      return;
    }

    const sceneState = useSceneStore.getState();
    const activeScene = sceneState.scenes.find(
      (s) => s.id === sceneState.activeSceneId,
    );
    const tok = activeScene?.tokensState.tokens.find((t) => t.id === tokenId);
    if (!tok) {
      return;
    }

    const linkedChar = tok.characterId
      ? useCharacterStore
          .getState()
          .characters.find((c) => c.id === tok.characterId)
      : undefined;
    const dexMod = linkedChar
      ? calculateInitiativeBonus(linkedChar.sheet)
      : 1;
    const conditions = [...(tok.conditions ?? [])];
    const initMods = getInitiativeModifiersFromConditions(conditions);
    const test = performD20Test({
      kind: "ability_check",
      abilityModifier: dexMod,
      exhaustion: linkedChar ? linkedChar.sheet.exhaustion : tok.exhaustion,
      advantageCount: initMods.advantageCount,
      disadvantageCount: initMods.disadvantageCount,
    });

    const entry: CombatantEntry = {
      id: crypto.randomUUID(),
      tokenId: tok.id,
      characterId: tok.characterId ?? null,
      name: linkedChar ? linkedChar.sheet.name : tok.name,
      disposition: tok.disposition,
      initiativeTotal: test.total,
      dexModifier: dexMod,
      tieBreakerOrder: encounter.combatants.length,
      conditions,
      hiddenFromPlayers: Boolean(tok.hiddenFromPlayers),
    };

    const sorted = sortCombatantsByInitiative([
      ...encounter.combatants,
      entry,
    ]);
    const nextEncounter: CombatEncounterState = {
      active: true,
      sceneId: activeScene?.id ?? encounter.sceneId,
      round: encounter.active ? encounter.round : 1,
      activeTurnIndex: Math.min(encounter.activeTurnIndex, sorted.length - 1),
      combatants: sorted,
    };

    set({ encounter: nextEncounter, isTurnOrderOpen: true });
    persistAndSyncEncounter(campaignId, nextEncounter);
  },

  upsertCharacterInitiative: ({ character, initiativeTotal, tokenId }) => {
    if (
      !guardAction({
        kind: "set_character_initiative",
        characterId: character.id,
      })
    ) {
      return;
    }
    const { campaignId, encounter } = get();
    const sceneState = useSceneStore.getState();
    const activeScene = sceneState.scenes.find(
      (s) => s.id === sceneState.activeSceneId,
    );

    if (campaignId && isPlayerOnServer()) {
      void upsertOwnInitiativeRemote({
        campaignId,
        characterId: character.id,
        initiativeTotal,
        dexModifier: calculateInitiativeBonus(character.sheet),
        tokenId:
          tokenId ??
          activeScene?.tokensState.tokens.find(
            (t) => t.characterId === character.id,
          )?.id ??
          null,
        sceneId: activeScene?.id ?? null,
      }).then((res) => {
        if (res.ok) {
          applyPlayerEncounter(campaignId, res.data);
        } else {
          useRoomStore.getState().pushNotice(res.error);
        }
      });
      return;
    }
    const linkedToken = tokenId
      ? activeScene?.tokensState.tokens.find((t) => t.id === tokenId)
      : activeScene?.tokensState.tokens.find(
          (t) => t.characterId === character.id,
        );

    const resolvedTokenId = linkedToken?.id ?? tokenId ?? null;
    const dexMod = calculateInitiativeBonus(character.sheet);

    const currentActiveId =
      encounter.active && encounter.combatants.length > 0
        ? (encounter.combatants[encounter.activeTurnIndex]?.id ?? null)
        : null;

    const existingIdx = encounter.combatants.findIndex(
      (c) =>
        c.characterId === character.id ||
        (resolvedTokenId !== null && c.tokenId === resolvedTokenId),
    );

    let nextList: CombatantEntry[];
    if (existingIdx >= 0) {
      nextList = encounter.combatants.map((c, idx) =>
        idx === existingIdx
          ? {
              ...c,
              tokenId: resolvedTokenId ?? c.tokenId,
              characterId: character.id,
              name: character.sheet.name,
              dexModifier: dexMod,
              initiativeTotal,
              conditions: linkedToken?.conditions ?? c.conditions,
              hiddenFromPlayers: Boolean(
                linkedToken?.hiddenFromPlayers ?? c.hiddenFromPlayers,
              ),
            }
          : c,
      );
    } else {
      const createdEntry: CombatantEntry = {
        id: crypto.randomUUID(),
        tokenId: resolvedTokenId,
        characterId: character.id,
        name: character.sheet.name,
        disposition: linkedToken?.disposition ?? "ally",
        initiativeTotal,
        dexModifier: dexMod,
        tieBreakerOrder: encounter.combatants.length,
        conditions: [...(linkedToken?.conditions ?? [])],
        hiddenFromPlayers: Boolean(linkedToken?.hiddenFromPlayers),
      };
      nextList = [...encounter.combatants, createdEntry];
    }

    const sorted = sortCombatantsByInitiative(nextList);
    const preservedIdx = currentActiveId
      ? Math.max(
          0,
          sorted.findIndex((c) => c.id === currentActiveId),
        )
      : 0;

    const nextEncounter: CombatEncounterState = {
      active: true,
      sceneId: activeScene?.id ?? encounter.sceneId,
      round: encounter.active ? encounter.round : 1,
      activeTurnIndex: preservedIdx,
      combatants: sorted,
    };

    set({ encounter: nextEncounter, isTurnOrderOpen: true });
    persistAndSyncEncounter(campaignId, nextEncounter);
  },

  setCombatantInitiative: (combatantId: string, newTotal: number) => {
    if (!Number.isFinite(newTotal)) {
      return;
    }
    const cleanTotal = Math.trunc(newTotal);
    const { campaignId, encounter } = get();
    const target = encounter.combatants.find((c) => c.id === combatantId);
    if (!target) {
      return;
    }
    if (!guardCombatantInitiative(target)) {
      return;
    }
    if (campaignId && isPlayerOnServer() && target.characterId) {
      void upsertOwnInitiativeRemote({
        campaignId,
        characterId: target.characterId,
        initiativeTotal: cleanTotal,
        dexModifier: target.dexModifier,
        tokenId: target.tokenId,
        sceneId: encounter.sceneId,
      }).then((res) => {
        if (res.ok) {
          applyPlayerEncounter(campaignId, res.data);
        } else {
          useRoomStore.getState().pushNotice(res.error);
        }
      });
      return;
    }

    const currentActiveId =
      encounter.combatants[encounter.activeTurnIndex]?.id ?? null;

    const sorted = sortCombatantsByInitiative(
      encounter.combatants.map((c) =>
        c.id === combatantId ? { ...c, initiativeTotal: cleanTotal } : c,
      ),
    );
    const preservedIdx = currentActiveId
      ? Math.max(
          0,
          sorted.findIndex((c) => c.id === currentActiveId),
        )
      : 0;

    const nextEncounter: CombatEncounterState = {
      ...encounter,
      activeTurnIndex: preservedIdx,
      combatants: sorted,
    };

    set({ encounter: nextEncounter });
    persistAndSyncEncounter(campaignId, nextEncounter);
  },

  removeCombatant: (combatantId: string) => {
    if (!guardAction({ kind: "manage_encounter" })) {
      return;
    }
    const { campaignId, encounter } = get();
    const nextList = encounter.combatants.filter((c) => c.id !== combatantId);
    const nextEncounter: CombatEncounterState = {
      ...encounter,
      active: nextList.length > 0 ? encounter.active : false,
      activeTurnIndex: Math.max(
        0,
        Math.min(encounter.activeTurnIndex, nextList.length - 1),
      ),
      combatants: nextList,
    };
    set({ encounter: nextEncounter });
    persistAndSyncEncounter(campaignId, nextEncounter);
  },

  rollCombatantInitiative: (combatantId: string) => {
    const { campaignId, encounter } = get();
    const target = encounter.combatants.find((c) => c.id === combatantId);
    if (!target || !guardCombatantInitiative(target)) {
      return;
    }

    const linkedChar = target.characterId
      ? useCharacterStore
          .getState()
          .characters.find((c) => c.id === target.characterId)
      : undefined;
    const exhaustion = linkedChar ? linkedChar.sheet.exhaustion : 0;
    const initMods = getInitiativeModifiersFromConditions(target.conditions);

    const test = performD20Test({
      kind: "ability_check",
      abilityModifier: target.dexModifier,
      exhaustion,
      advantageCount: initMods.advantageCount,
      disadvantageCount: initMods.disadvantageCount,
    });

    // Rolagem pública primeiro (mantém sigilo se for criatura oculta)
    const announceRoll = () =>
      useRoomStore.getState().sendRoll({
        expression: test.roll.expression,
        visibility: target.hiddenFromPlayers ? "gm_only" : "public",
        authorOverrideName: target.name,
        flavor: "Iniciativa",
        precomputedRoll: test.roll,
        d20Test: {
          kind: "ability_check",
          rollMode: test.rollMode,
          exhaustion: test.exhaustion,
          exhaustionPenalty: test.exhaustionPenalty,
        },
      });

    if (campaignId && isPlayerOnServer() && target.characterId) {
      announceRoll();
      void upsertOwnInitiativeRemote({
        campaignId,
        characterId: target.characterId,
        initiativeTotal: test.total,
        dexModifier: target.dexModifier,
        tokenId: target.tokenId,
        sceneId: encounter.sceneId,
      }).then((res) => {
        if (res.ok) {
          applyPlayerEncounter(campaignId, res.data);
        } else {
          useRoomStore.getState().pushNotice(res.error);
        }
      });
      return;
    }

    const currentActiveId =
      encounter.combatants[encounter.activeTurnIndex]?.id ?? null;

    const updatedList = sortCombatantsByInitiative(
      encounter.combatants.map((c) =>
        c.id === combatantId ? { ...c, initiativeTotal: test.total } : c,
      ),
    );
    const preservedIdx = currentActiveId
      ? Math.max(
          0,
          updatedList.findIndex((c) => c.id === currentActiveId),
        )
      : 0;

    const nextEncounter: CombatEncounterState = {
      ...encounter,
      activeTurnIndex: preservedIdx,
      combatants: updatedList,
    };

    set({ encounter: nextEncounter });
    persistAndSyncEncounter(campaignId, nextEncounter);
    announceRoll();
  },

  rollAllMonstersInitiative: () => {
    if (!guardAction({ kind: "manage_encounter" })) {
      return;
    }
    const { campaignId, encounter } = get();
    if (!encounter.active) {
      return;
    }

    const updated = encounter.combatants.map((c) => {
      if (c.characterId !== null) {
        return c;
      }
      const initMods = getInitiativeModifiersFromConditions(c.conditions);
      const test = performD20Test({
        kind: "ability_check",
        abilityModifier: c.dexModifier,
        advantageCount: initMods.advantageCount,
        disadvantageCount: initMods.disadvantageCount,
      });
      return { ...c, initiativeTotal: test.total };
    });

    const sorted = sortCombatantsByInitiative(updated);
    const nextEncounter: CombatEncounterState = {
      ...encounter,
      activeTurnIndex: 0,
      combatants: sorted,
    };

    set({ encounter: nextEncounter });
    persistAndSyncEncounter(campaignId, nextEncounter);
    useRoomStore
      .getState()
      .sendChatMessage(
        "🎲 Iniciativa dos monstros/NPCs rolada em lote pelo Mestre.",
        "gm_only",
      );
  },

  nextTurn: () => {
    const { campaignId, encounter } = get();
    if (!encounter.active || encounter.combatants.length === 0) {
      return;
    }
    const current =
      encounter.activeTurnIndex >= 0
        ? (encounter.combatants[encounter.activeTurnIndex] ?? null)
        : null;
    if (
      !guardAction({
        kind: "advance_turn",
        activeCharacterId: current?.characterId ?? null,
      })
    ) {
      return;
    }

    // Jogador no Supabase: o servidor confere a posse do turno e avança.
    if (campaignId && isPlayerOnServer()) {
      void endOwnTurnRemote(campaignId).then((res) => {
        if (!res.ok) {
          useRoomStore.getState().pushNotice(res.error);
          return;
        }
        const { encounter: visible, activeCombatant, expiredConditions } =
          res.data;
        applyPlayerEncounter(campaignId, visible);
        if (!activeCombatant) {
          return;
        }
        // Reflete localmente o que o servidor já gravou (sem regravar).
        if (activeCombatant.characterId) {
          useCharacterStore.getState().updateCharacterSheet(
            activeCombatant.characterId,
            (prev) => ({ ...prev, actionEconomy: createFreshActionEconomy() }),
            { trusted: true, skipRemote: true },
          );
        }
        if (activeCombatant.tokenId && expiredConditions.length > 0) {
          useSceneStore.getState().updateActiveScene(
            (scene) => ({
              ...scene,
              tokensState: {
                ...scene.tokensState,
                tokens: scene.tokensState.tokens.map((t) =>
                  t.id === activeCombatant.tokenId
                    ? { ...t, conditions: activeCombatant.conditions }
                    : t,
                ),
              },
            }),
            { trusted: true, skipRemote: true },
          );
        }
        const expiredNote =
          expiredConditions.length > 0
            ? ` (Expirou: ${expiredConditions.join(", ")})`
            : "";
        useRoomStore
          .getState()
          .sendChatMessage(
            `▶️ Rodada ${visible.round} · Turno de ${activeCombatant.name}${expiredNote}`,
            "public",
          );
      });
      return;
    }

    const outcome = advanceCombatTurn(encounter);
    set({ encounter: outcome.state });
    persistAndSyncEncounter(campaignId, outcome.state);

    const active = outcome.activeCombatant;
    if (!active) {
      return;
    }

    // Renova Economia de Ação do personagem ativo (efeito do avanço autorizado)
    if (active.characterId) {
      useCharacterStore.getState().updateCharacterSheet(
        active.characterId,
        (prev) => ({ ...prev, actionEconomy: createFreshActionEconomy() }),
        { trusted: true },
      );
    }

    // Sincroniza condições expiradas de volta no token da cena
    if (active.tokenId && outcome.expiredConditions.length > 0) {
      useSceneStore.getState().updateActiveScene(
        (scene) => ({
          ...scene,
          tokensState: {
            ...scene.tokensState,
            tokens: scene.tokensState.tokens.map((t) =>
              t.id === active.tokenId
                ? { ...t, conditions: active.conditions }
                : t,
            ),
          },
        }),
        { trusted: true },
      );
    }

    // Respeita sigilo de inimigos ocultos ao anunciar turno
    if (!active.hiddenFromPlayers) {
      const expiredNote =
        outcome.expiredConditions.length > 0
          ? ` (Expirou: ${outcome.expiredConditions.join(", ")})`
          : "";
      useRoomStore
        .getState()
        .sendChatMessage(
          `▶️ Rodada ${outcome.state.round} · Turno de ${active.name}${expiredNote}`,
          "public",
        );
    }
  },

  previousTurn: () => {
    if (!guardAction({ kind: "manage_encounter" })) {
      return;
    }
    const { campaignId, encounter } = get();
    if (!encounter.active || encounter.combatants.length === 0) {
      return;
    }
    const outcome = rewindCombatTurn(encounter);
    set({ encounter: outcome.state });
    persistAndSyncEncounter(campaignId, outcome.state);
  },

  applyBatchVitalChange: (tokenIds, mode, amount) => {
    const cleanAmount = Math.max(0, Math.trunc(amount));
    if (cleanAmount <= 0 || tokenIds.length === 0) {
      return;
    }

    const sceneStore = useSceneStore.getState();
    const activeScene = sceneStore.scenes.find(
      (s) => s.id === sceneStore.activeSceneId,
    );
    if (!activeScene) {
      return;
    }

    const charStore = useCharacterStore.getState();
    const standaloneIds = new Set<string>();
    let deniedCount = 0;

    for (const tokId of tokenIds) {
      const tok = activeScene.tokensState.tokens.find((t) => t.id === tokId);
      if (!tok) {
        continue;
      }
      // Mestre: qualquer alvo. Jogador: só tokens dos próprios personagens.
      if (!isAllowed({ kind: "apply_vital_change", token: tok })) {
        deniedCount += 1;
        continue;
      }
      if (tok.characterId) {
        if (mode === "damage") {
          charStore.inflictDamageToCharacter(tok.characterId, cleanAmount);
        } else if (mode === "heal") {
          charStore.healCharacter(tok.characterId, cleanAmount);
        } else {
          charStore.grantTempHpToCharacter(tok.characterId, cleanAmount);
        }
      } else {
        standaloneIds.add(tok.id);
      }
    }

    if (deniedCount > 0) {
      useRoomStore
        .getState()
        .pushNotice(
          deniedCount === tokenIds.length
            ? "Só o Mestre aplica dano, cura ou PV Temporários nesses alvos."
            : `${deniedCount} alvo(s) ignorado(s): só o Mestre altera PV de criaturas que não são suas.`,
        );
    }

    if (standaloneIds.size === 0) {
      return;
    }

    const gmConcentrationAlerts: Array<{ name: string; dc: number }> = [];

    sceneStore.updateActiveScene((scene) => ({
      ...scene,
      tokensState: {
        ...scene.tokensState,
        tokens: scene.tokensState.tokens.map((tok) => {
          if (!standaloneIds.has(tok.id)) {
            return tok;
          }

          if (mode === "damage") {
            const res = applyDamage(
              {
                hpCurrent: tok.hpCurrent,
                hpMax: tok.hpMax,
                hpTemp: tok.hpTemp,
              },
              cleanAmount,
              { isConcentrating: Boolean(tok.isConcentrating) },
            );

            if (
              res.concentrationSaveRequired &&
              res.concentrationDc !== null &&
              !res.droppedToZeroHp
            ) {
              gmConcentrationAlerts.push({
                name: tok.name,
                dc: res.concentrationDc,
              });
            }

            return {
              ...tok,
              hpCurrent: res.hpCurrent,
              hpTemp: res.hpTemp,
              isConcentrating: res.droppedToZeroHp
                ? false
                : tok.isConcentrating,
            };
          }

          if (mode === "heal") {
            const healed = applyHealing(
              {
                hpCurrent: tok.hpCurrent,
                hpMax: tok.hpMax,
                hpTemp: tok.hpTemp,
              },
              cleanAmount,
            );
            return { ...tok, hpCurrent: healed.hpCurrent };
          }

          return {
            ...tok,
            hpTemp: applyTempHp(tok.hpTemp, cleanAmount),
          };
        }),
      },
    }));

    for (const alert of gmConcentrationAlerts) {
      useRoomStore
        .getState()
        .sendChatMessage(
          `⚡ [Mestre] ${alert.name} sofreu ${cleanAmount} de dano concentrando -> Salvaguarda de CON CD ${alert.dc}.`,
          "gm_only",
        );
    }
  },

  upsertTokenCondition: (tokenId, key, remainingRounds) => {
    if (!guardTokenConditions(tokenId)) {
      return;
    }
    const { campaignId, encounter } = get();
    const breaksConc = conditionBreaksConcentration(key);

    const sceneStore = useSceneStore.getState();
    let linkedCharacterId: string | null = null;

    sceneStore.updateActiveScene((scene) => ({
      ...scene,
      tokensState: {
        ...scene.tokensState,
        tokens: scene.tokensState.tokens.map((tok) => {
          if (tok.id !== tokenId) {
            return tok;
          }
          linkedCharacterId = tok.characterId ?? null;
          const prevConds = tok.conditions ?? [];
          const filtered = prevConds.filter((c) => c.key !== key);
          const nextConds: ActiveCondition[] = [
            ...filtered,
            { key, remainingRounds },
          ];
          return {
            ...tok,
            conditions: nextConds,
            isConcentrating: breaksConc ? false : tok.isConcentrating,
          };
        }),
      },
    }));

    if (breaksConc && linkedCharacterId) {
      useCharacterStore
        .getState()
        .updateCharacterSheet(linkedCharacterId, (prev) => ({
          ...prev,
          isConcentrating: false,
          concentratingSpellName: undefined,
        }));
    }

    if (encounter.combatants.some((c) => c.tokenId === tokenId)) {
      const nextEncounter: CombatEncounterState = {
        ...encounter,
        combatants: encounter.combatants.map((c) => {
          if (c.tokenId !== tokenId) {
            return c;
          }
          const filtered = c.conditions.filter((cond) => cond.key !== key);
          return {
            ...c,
            conditions: [...filtered, { key, remainingRounds }],
          };
        }),
      };
      set({ encounter: nextEncounter });
      persistAndSyncEncounter(campaignId, nextEncounter);
    }
  },

  removeTokenCondition: (tokenId, key) => {
    if (!guardTokenConditions(tokenId)) {
      return;
    }
    const { campaignId, encounter } = get();

    useSceneStore.getState().updateActiveScene((scene) => ({
      ...scene,
      tokensState: {
        ...scene.tokensState,
        tokens: scene.tokensState.tokens.map((tok) =>
          tok.id === tokenId
            ? {
                ...tok,
                conditions: (tok.conditions ?? []).filter((c) => c.key !== key),
              }
            : tok,
        ),
      },
    }));

    if (encounter.combatants.some((c) => c.tokenId === tokenId)) {
      const nextEncounter: CombatEncounterState = {
        ...encounter,
        combatants: encounter.combatants.map((c) =>
          c.tokenId === tokenId
            ? {
                ...c,
                conditions: c.conditions.filter((cond) => cond.key !== key),
              }
            : c,
        ),
      };
      set({ encounter: nextEncounter });
      persistAndSyncEncounter(campaignId, nextEncounter);
    }
  },

  spawnMonsterToActiveScene: (monster, options = {}) => {
    if (!guardAction({ kind: "edit_gm_private" })) {
      return;
    }
    const hidden = Boolean(options.hiddenFromPlayers);
    const sceneStore = useSceneStore.getState();

    let createdTokenId: string | null = null;
    let spawnedDisplayName = monster.name;
    sceneStore.updateActiveScene((scene) => {
      const count = scene.tokensState.tokens.filter((t) =>
        t.name.startsWith(monster.name),
      ).length;
      spawnedDisplayName =
        count === 0 ? monster.name : `${monster.name} #${count + 1}`;
      createdTokenId = crypto.randomUUID();

      return {
        ...scene,
        tokensState: {
          ...scene.tokensState,
          tokens: [
            ...scene.tokensState.tokens,
            {
              id: createdTokenId,
              characterId: null,
              name: spawnedDisplayName,
              position: {
                xFeet: 55 + ((count * 5) % 25),
                yFeet: 20 + ((count * 5) % 30),
              },
              sizeFeet: monster.sizeFeet,
              hpCurrent: monster.hpMax,
              hpMax: monster.hpMax,
              hpTemp: 0,
              exhaustion: 0,
              heroicInspiration: false,
              disposition: "hostile",
              color: monster.color,
              hiddenFromPlayers: hidden,
              conditions: [],
            },
          ],
        },
      };
    });

    if (createdTokenId && get().encounter.active) {
      const dexMod = getAbilityModifier(monster.abilityScores.dex);
      const test = performD20Test({
        kind: "ability_check",
        abilityModifier: dexMod,
      });
      const { campaignId, encounter } = get();
      const entry: CombatantEntry = {
        id: crypto.randomUUID(),
        tokenId: createdTokenId,
        characterId: null,
        name: spawnedDisplayName,
        disposition: "hostile",
        initiativeTotal: test.total,
        dexModifier: dexMod,
        tieBreakerOrder: encounter.combatants.length,
        conditions: [],
        hiddenFromPlayers: hidden,
      };
      const sorted = sortCombatantsByInitiative([
        ...encounter.combatants,
        entry,
      ]);
      const nextEncounter = { ...encounter, combatants: sorted };
      set({ encounter: nextEncounter });
      persistAndSyncEncounter(campaignId, nextEncounter);
    }
  },

  rollMonsterAttack: (monster, attack, visibility) => {
    if (!guardAction({ kind: "edit_gm_private" })) {
      return;
    }
    const test = performD20Test({
      kind: "attack",
      abilityModifier: attack.attackBonus,
    });

    useRoomStore.getState().sendRoll({
      expression: test.roll.expression,
      visibility,
      authorOverrideName: monster.name,
      flavor: `${attack.name} · Ataque`,
      damageFormula: attack.damageFormula,
      precomputedRoll: test.roll,
      d20Test: {
        kind: "attack",
        rollMode: test.rollMode,
        exhaustion: 0,
        exhaustionPenalty: 0,
      },
    });
  },

  addCustomMonster: (monsterInput) => {
    assertGmPrivateAccess();
    const { campaignId, bestiary } = get();
    const created: MonsterStatBlock = {
      ...monsterInput,
      id: crypto.randomUUID(),
    };
    const nextList = [created, ...bestiary];
    if (campaignId) {
      saveCampaignBestiary(campaignId, nextList);
    }
    set({ bestiary: nextList });
    return created;
  },

  importBestiaryJson: (jsonText) => {
    assertGmPrivateAccess();
    const { campaignId, bestiary } = get();
    const imported = parseBestiaryFromJson(jsonText);
    const existingIds = new Set(bestiary.map((m) => m.id));
    const merged = [
      ...imported.map((m) =>
        existingIds.has(m.id) ? { ...m, id: crypto.randomUUID() } : m,
      ),
      ...bestiary,
    ];
    if (campaignId) {
      saveCampaignBestiary(campaignId, merged);
    }
    set({ bestiary: merged });
    return imported;
  },

  deleteMonsterFromBestiary: (monsterId) => {
    if (!guardAction({ kind: "edit_gm_private" })) {
      return;
    }
    const { campaignId, bestiary } = get();
    if (bestiary.length <= 1) {
      return;
    }
    const nextList = bestiary.filter((m) => m.id !== monsterId);
    if (campaignId) {
      saveCampaignBestiary(campaignId, nextList);
    }
    set({ bestiary: nextList });
  },

  setGmNotes: (gmNotes) => {
    if (!guardAction({ kind: "edit_gm_private" })) {
      return;
    }
    const { campaignId } = get();
    if (campaignId) {
      saveCampaignGmNotes(campaignId, gmNotes);
    }
    set({ gmNotes });
  },

  createAndShareHandout: ({ title, content, imageUrl, shareNow }) => {
    assertGmPrivateAccess();
    const { campaignId, handouts } = get();
    const self = useRoomStore.getState().self;

    const handout: CampaignHandout = {
      id: crypto.randomUUID(),
      title: title.trim() || "Documento da Campanha",
      content: content.trim(),
      imageUrl,
      sharedAt: new Date().toISOString(),
      sharedBy: self?.displayName ?? "Mestre",
    };

    const nextList = [handout, ...handouts];
    if (campaignId) {
      saveCampaignHandouts(campaignId, nextList);
    }

    set({
      handouts: nextList,
      ...(shareNow ? { activeSharedHandout: handout } : {}),
    });

    if (shareNow) {
      broadcastHandoutShareToRoom(handout);
      useRoomStore
        .getState()
        .sendChatMessage(
          `📜 O Mestre exibiu um Handout para a mesa: "${handout.title}".`,
          "public",
        );
    }

    return handout;
  },

  shareExistingHandout: (handoutId) => {
    if (!guardAction({ kind: "edit_gm_private" })) {
      return;
    }
    const target = get().handouts.find((h) => h.id === handoutId);
    if (!target) {
      return;
    }
    set({ activeSharedHandout: target });
    broadcastHandoutShareToRoom(target);
  },

  dismissHandoutLocal: () => set({ activeSharedHandout: null }),

  closeHandoutForEveryone: () => {
    if (!guardAction({ kind: "edit_gm_private" })) {
      return;
    }
    set({ activeSharedHandout: null });
    broadcastHandoutShareToRoom(null);
  },
}));

// Sincroniza estado de encontro, handouts e snapshots entre abas / Supabase
registerRoomCombatSyncHooks({
  onRemoteCombatUpdate: (encounter) => {
    useCombatStore.setState((state) => {
      if (state.campaignId) {
        saveCampaignEncounter(state.campaignId, encounter);
      }
      return {
        encounter,
        isTurnOrderOpen: encounter.active ? state.isTurnOrderOpen : false,
      };
    });
  },
  onRemoteHandoutShare: (handout) => {
    useCombatStore.setState({ activeSharedHandout: handout });
  },
  getCombatSnapshot: () => {
    const s = useCombatStore.getState();
    return {
      encounter: s.encounter,
      activeSharedHandout: s.activeSharedHandout,
    };
  },
  onApplyCombatSnapshot: (campaignId, encounter, activeSharedHandout) => {
    saveCampaignEncounter(campaignId, encounter);
    useCombatStore.setState((state) => {
      if (state.campaignId && state.campaignId !== campaignId) {
        return state;
      }
      return {
        campaignId,
        encounter,
        isTurnOrderOpen: encounter.active ? state.isTurnOrderOpen : false,
        ...(activeSharedHandout !== undefined ? { activeSharedHandout } : {}),
      };
    });
  },
});

export { CONDITIONS_55E };
