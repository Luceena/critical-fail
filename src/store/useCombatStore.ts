import { create } from "zustand";
import {
  CONDITIONS_55E,
  advanceCombatTurn,
  applyDamage,
  applyHealing,
  applyTempHp,
  calculateInitiativeBonus,
  conditionBreaksConcentration,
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
import type {
  ActiveCondition,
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

export interface CombatStoreState {
  campaignId: string | null;
  encounter: CombatEncounterState;
  bestiary: MonsterStatBlock[];
  gmNotes: string;
  handouts: CampaignHandout[];
  activeSharedHandout: CampaignHandout | null;
  isGmScreenOpen: boolean;

  initCampaignCombat: (campaignId: string) => void;
  openGmScreen: () => void;
  closeGmScreen: () => void;

  // Controle de Encontro e Iniciativa
  startEncounterFromActiveScene: () => void;
  endEncounter: () => void;
  addTokenToEncounter: (tokenId: string) => void;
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

function persistAndSyncEncounter(
  campaignId: string | null,
  encounter: CombatEncounterState,
): void {
  if (campaignId) {
    saveCampaignEncounter(campaignId, encounter);
  }
  broadcastCombatUpdateToRoom(encounter);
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
  bestiary: [],
  gmNotes: "",
  handouts: [],
  activeSharedHandout: null,
  isGmScreenOpen: false,

  initCampaignCombat: (campaignId: string) => {
    set({
      campaignId,
      encounter: loadCampaignEncounter(campaignId),
      bestiary: loadCampaignBestiary(campaignId),
      gmNotes: loadCampaignGmNotes(campaignId),
      handouts: loadCampaignHandouts(campaignId),
      activeSharedHandout: null,
      isGmScreenOpen: false,
    });
  },

  openGmScreen: () => set({ isGmScreenOpen: true }),
  closeGmScreen: () => set({ isGmScreenOpen: false }),

  startEncounterFromActiveScene: () => {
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

        // Rola iniciativa automática para todos ao iniciar (jogadores podem rerrolar a sua se quiserem)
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
    const { campaignId, encounter } = get();
    if (encounter.combatants.some((c) => c.tokenId === tokenId)) {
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

    set({ encounter: nextEncounter });
    persistAndSyncEncounter(campaignId, nextEncounter);
  },

  removeCombatant: (combatantId: string) => {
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
    if (!target) {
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

    // Mantém sigilo se for criatura oculta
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
  },

  rollAllMonstersInitiative: () => {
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

    const outcome = advanceCombatTurn(encounter);
    set({ encounter: outcome.state });
    persistAndSyncEncounter(campaignId, outcome.state);

    const active = outcome.activeCombatant;
    if (!active) {
      return;
    }

    // Renova Economia de Ação do personagem ativo
    if (active.characterId) {
      useCharacterStore.getState().resetTurnEconomy(active.characterId);
    }

    // Sincroniza condições expiradas de volta no token da cena
    if (active.tokenId && outcome.expiredConditions.length > 0) {
      useSceneStore.getState().updateActiveScene((scene) => ({
        ...scene,
        tokensState: {
          ...scene.tokensState,
          tokens: scene.tokensState.tokens.map((t) =>
            t.id === active.tokenId
              ? { ...t, conditions: active.conditions }
              : t,
          ),
        },
      }));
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

    for (const tokId of tokenIds) {
      const tok = activeScene.tokensState.tokens.find((t) => t.id === tokId);
      if (!tok) {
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
    const { campaignId, encounter } = get();
    const breaksConc = conditionBreaksConcentration(key);

    // Atualiza no token da cena ativa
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
    const hidden = Boolean(options.hiddenFromPlayers);
    const sceneStore = useSceneStore.getState();

    let createdTokenId: string | null = null;
    sceneStore.updateActiveScene((scene) => {
      const count = scene.tokensState.tokens.filter((t) =>
        t.name.startsWith(monster.name),
      ).length;
      const displayName =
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
              name: displayName,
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
        name: monster.name,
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
    const { campaignId } = get();
    if (campaignId) {
      saveCampaignGmNotes(campaignId, gmNotes);
    }
    set({ gmNotes });
  },

  createAndShareHandout: ({ title, content, imageUrl, shareNow }) => {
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
    const target = get().handouts.find((h) => h.id === handoutId);
    if (!target) {
      return;
    }
    set({ activeSharedHandout: target });
    broadcastHandoutShareToRoom(target);
  },

  dismissHandoutLocal: () => set({ activeSharedHandout: null }),

  closeHandoutForEveryone: () => {
    set({ activeSharedHandout: null });
    broadcastHandoutShareToRoom(null);
  },
}));

// Sincroniza estado de encontro e handouts entre abas / Supabase
registerRoomCombatSyncHooks({
  onRemoteCombatUpdate: (encounter) => {
    useCombatStore.setState((state) => {
      if (state.campaignId) {
        saveCampaignEncounter(state.campaignId, encounter);
      }
      return { encounter };
    });
  },
  onRemoteHandoutShare: (handout) => {
    useCombatStore.setState({ activeSharedHandout: handout });
  },
});

export { CONDITIONS_55E };
