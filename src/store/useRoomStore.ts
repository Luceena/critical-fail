import { create } from "zustand";
import {
  rerollDie,
  rollCriticalDamage,
  rollDice,
  type RollResult,
} from "@/engine";
import {
  PARTICIPANT_PALETTE,
  connectRoomTransport,
  ensureCampaignSummary,
  getOrCreateTabParticipant,
  loadCampaignLogs,
  saveCampaignLogs,
  saveCampaignSummary,
  saveTabParticipant,
  type RoomTransportConnection,
} from "@/lib/realtime";
import {
  getRuntimeMode,
  hydrateCampaignFromSupabase,
  insertRollLogToSupabase,
  updateRollLogInSupabase,
  upsertCampaignToSupabase,
} from "@/lib/supabase";
import type {
  CampaignCharacter,
  CampaignHandout,
  CampaignSummary,
  CombatEncounterState,
  EphemeralRulerState,
  MapPingEvent,
  MemberRole,
  RollLogPayload,
  RollVisibility,
  RoomLogEntry,
  RoomParticipant,
  RoomStateSnapshot,
  RuntimeMode,
  TacticalPointFeet,
  TacticalScene,
  WeaponMastery,
} from "@/types";

export interface SendRollOptions {
  expression: string;
  visibility: RollVisibility;
  flavor?: string;
  authorOverrideName?: string;
  weaponMastery?: WeaponMastery;
  damageFormula?: string;
  isCriticalDamageRoll?: boolean;
  /** Marca a rolagem como dano para habilitar "Aplicar no alvo" no cartão. */
  isDamageRoll?: boolean;
  d20Test?: RollLogPayload["d20Test"];
  precomputedRoll?: RollResult;
}

export interface RoomCharacterSyncHooks {
  onRemoteCharacterUpsert: (character: CampaignCharacter) => void;
  onRemoteCharacterDelete: (characterId: string) => void;
  getCharactersSnapshot?: () => CampaignCharacter[];
  onApplyCharactersSnapshot?: (
    campaignId: string,
    characters: CampaignCharacter[],
  ) => void;
}

export interface RoomSceneSyncHooks {
  onRemoteTokenDrag: (
    sceneId: string,
    tokenId: string,
    position: TacticalPointFeet,
  ) => void;
  onRemoteRulerMove: (
    senderId: string,
    sceneId: string,
    ruler: EphemeralRulerState | null,
  ) => void;
  onRemoteMapPing: (sceneId: string, ping: MapPingEvent) => void;
  onRemoteSceneUpdate: (scene: TacticalScene) => void;
  onRemoteSceneActivate: (sceneId: string) => void;
  onRemoteSceneDelete: (sceneId: string) => void;
  getScenesSnapshot?: () => {
    scenes: TacticalScene[];
    activeSceneId: string | null;
  };
  onApplyScenesSnapshot?: (
    campaignId: string,
    scenes: TacticalScene[],
    activeSceneId: string | null,
  ) => void;
}

export interface RoomCombatSyncHooks {
  onRemoteCombatUpdate: (encounter: CombatEncounterState) => void;
  onRemoteHandoutShare: (handout: CampaignHandout | null) => void;
  getCombatSnapshot?: () => {
    encounter: CombatEncounterState;
    activeSharedHandout: CampaignHandout | null;
  };
  onApplyCombatSnapshot?: (
    campaignId: string,
    encounter: CombatEncounterState,
    activeSharedHandout?: CampaignHandout | null,
  ) => void;
}

let activeTransport: RoomTransportConnection | null = null;
let characterSyncHooks: RoomCharacterSyncHooks | null = null;
let sceneSyncHooks: RoomSceneSyncHooks | null = null;
let combatSyncHooks: RoomCombatSyncHooks | null = null;

export function registerRoomCharacterSyncHooks(
  hooks: RoomCharacterSyncHooks,
): void {
  characterSyncHooks = hooks;
}

export function registerRoomSceneSyncHooks(hooks: RoomSceneSyncHooks): void {
  sceneSyncHooks = hooks;
}

export function registerRoomCombatSyncHooks(hooks: RoomCombatSyncHooks): void {
  combatSyncHooks = hooks;
}

export function broadcastCharacterUpsertToRoom(
  character: CampaignCharacter,
): void {
  activeTransport?.broadcastCharacterUpsert(character);
}

export function broadcastCharacterDeleteToRoom(characterId: string): void {
  activeTransport?.broadcastCharacterDelete(characterId);
}

export function broadcastTokenDragToRoom(
  sceneId: string,
  tokenId: string,
  position: TacticalPointFeet,
): void {
  activeTransport?.broadcastTokenDragThrottled(sceneId, tokenId, position);
}

export function broadcastRulerMoveToRoom(
  sceneId: string,
  ruler: EphemeralRulerState | null,
): void {
  activeTransport?.broadcastRulerMoveThrottled(sceneId, ruler);
}

export function broadcastMapPingToRoom(
  sceneId: string,
  ping: MapPingEvent,
): void {
  activeTransport?.broadcastMapPing(sceneId, ping);
}

export function broadcastSceneUpdateToRoom(scene: TacticalScene): void {
  activeTransport?.broadcastSceneUpdate(scene);
}

export function broadcastSceneActivateToRoom(sceneId: string): void {
  activeTransport?.broadcastSceneActivate(sceneId);
}

export function broadcastSceneDeleteToRoom(sceneId: string): void {
  activeTransport?.broadcastSceneDelete(sceneId);
}

export function broadcastCombatUpdateToRoom(
  encounter: CombatEncounterState,
): void {
  activeTransport?.broadcastCombatUpdate(encounter);
}

export function broadcastHandoutShareToRoom(
  handout: CampaignHandout | null,
): void {
  activeTransport?.broadcastHandoutShare(handout);
}

export interface RoomState {
  campaign: CampaignSummary | null;
  self: RoomParticipant | null;
  participants: RoomParticipant[];
  logs: RoomLogEntry[];
  connectionState: "connecting" | "connected" | "disconnected";
  runtimeMode: RuntimeMode;
  joinRoom: (campaignId: string) => () => void;
  setSelfRole: (role: MemberRole) => void;
  setSelfDisplayName: (displayName: string) => void;
  sendChatMessage: (
    text: string,
    visibility: RollVisibility,
    extraPayload?: Partial<RollLogPayload>,
  ) => void;
  sendRoll: (options: SendRollOptions) => RoomLogEntry | null;
  rollDamageFromCard: (
    damageFormula: string,
    critical: boolean,
    visibility: RollVisibility,
    sourceLabel?: string,
  ) => RoomLogEntry | null;
  rerollDieWithInspiration: (
    entryId: string,
    groupIndex: number,
    dieIndex: number,
  ) => void;
}

export const useRoomStore = create<RoomState>((set, get) => ({
  campaign: null,
  self: null,
  participants: [],
  logs: [],
  connectionState: "disconnected",
  runtimeMode: getRuntimeMode(),

  joinRoom: (campaignId: string) => {
    activeTransport?.disconnect();
    activeTransport = null;

    const runtimeMode = getRuntimeMode();
    const campaign = ensureCampaignSummary(campaignId);
    const self = getOrCreateTabParticipant(campaignId);
    const initialLogs = loadCampaignLogs(campaignId);

    set({
      campaign,
      self,
      participants: [self],
      logs: initialLogs,
      connectionState: "connecting",
      runtimeMode,
    });

    const applySnapshotToStores = (snapshot: RoomStateSnapshot) => {
      if (snapshot.campaign.id !== campaignId) {
        return;
      }
      saveCampaignSummary(snapshot.campaign);
      set((state) => {
        // Mescla logs locais e remotos preservando ordem cronológica sem duplicatas
        const byId = new Map<string, RoomLogEntry>();
        for (const item of state.logs) {
          byId.set(item.id, item);
        }
        for (const item of snapshot.logs) {
          byId.set(item.id, item);
        }
        const mergedLogs = Array.from(byId.values()).sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        );
        saveCampaignLogs(campaignId, mergedLogs);
        return {
          campaign: snapshot.campaign,
          logs: mergedLogs,
        };
      });

      if (snapshot.characters.length > 0) {
        characterSyncHooks?.onApplyCharactersSnapshot?.(
          campaignId,
          snapshot.characters,
        );
      }
      if (snapshot.scenes.length > 0) {
        sceneSyncHooks?.onApplyScenesSnapshot?.(
          campaignId,
          snapshot.scenes,
          snapshot.activeSceneId,
        );
      }
      combatSyncHooks?.onApplyCombatSnapshot?.(
        campaignId,
        snapshot.encounter,
        snapshot.activeSharedHandout,
      );
    };

    let disposed = false;

    if (runtimeMode === "supabase") {
      void hydrateCampaignFromSupabase(campaignId).then((remoteSnapshot) => {
        if (!disposed && remoteSnapshot) {
          applySnapshotToStores(remoteSnapshot);
        }
      });
    }

    const transport = connectRoomTransport(campaignId, self, {
      onParticipantsChange: (participants) => {
        set({ participants });
      },
      onLogAppend: (entry) => {
        set((state) => {
          if (state.logs.some((existing) => existing.id === entry.id)) {
            return state;
          }
          const updated = [...state.logs, entry];
          saveCampaignLogs(campaignId, updated);
          return { logs: updated };
        });
      },
      onLogUpdate: (entry) => {
        set((state) => {
          const updated = state.logs.map((item) =>
            item.id === entry.id ? entry : item,
          );
          saveCampaignLogs(campaignId, updated);
          return { logs: updated };
        });
      },
      onCampaignUpdate: (updatedCampaign) => {
        saveCampaignSummary(updatedCampaign);
        set({ campaign: updatedCampaign });
      },
      onCharacterUpsert: (character) => {
        characterSyncHooks?.onRemoteCharacterUpsert(character);
      },
      onCharacterDelete: (characterId) => {
        characterSyncHooks?.onRemoteCharacterDelete(characterId);
      },
      onTokenDrag: (sceneId, tokenId, position) => {
        sceneSyncHooks?.onRemoteTokenDrag(sceneId, tokenId, position);
      },
      onRulerMove: (senderId, sceneId, ruler) => {
        sceneSyncHooks?.onRemoteRulerMove(senderId, sceneId, ruler);
      },
      onMapPing: (sceneId, ping) => {
        sceneSyncHooks?.onRemoteMapPing(sceneId, ping);
      },
      onSceneUpdate: (scene) => {
        sceneSyncHooks?.onRemoteSceneUpdate(scene);
      },
      onSceneActivate: (sceneId) => {
        sceneSyncHooks?.onRemoteSceneActivate(sceneId);
      },
      onSceneDelete: (sceneId) => {
        sceneSyncHooks?.onRemoteSceneDelete(sceneId);
      },
      onCombatUpdate: (encounter) => {
        combatSyncHooks?.onRemoteCombatUpdate(encounter);
      },
      onHandoutShare: (handout) => {
        combatSyncHooks?.onRemoteHandoutShare(handout);
      },
      onSyncRequested: (requesterId) => {
        const state = get();
        if (!state.campaign || !state.self || requesterId === state.self.memberId) {
          return;
        }
        // Prioriza o Mestre para responder ao handshake; se não houver Mestre online, o 1º par responde
        const otherPeers = state.participants.filter(
          (p) => p.memberId !== requesterId,
        );
        const gmOnline = otherPeers.find((p) => p.role === "gm");
        const shouldRespond = gmOnline
          ? gmOnline.memberId === state.self.memberId
          : (otherPeers[0]?.memberId ?? state.self.memberId) ===
            state.self.memberId;

        if (!shouldRespond) {
          return;
        }

        const chars = characterSyncHooks?.getCharactersSnapshot?.() ?? [];
        const sceneSnap = sceneSyncHooks?.getScenesSnapshot?.() ?? {
          scenes: [],
          activeSceneId: null,
        };
        const combatSnap = combatSyncHooks?.getCombatSnapshot?.() ?? {
          encounter: {
            active: false,
            sceneId: null,
            round: 1,
            activeTurnIndex: 0,
            combatants: [],
          },
          activeSharedHandout: null,
        };

        transport.broadcastStateSnapshot(
          {
            campaign: {
              ...state.campaign,
              activeSceneId: sceneSnap.activeSceneId,
            },
            characters: chars,
            scenes: sceneSnap.scenes,
            activeSceneId: sceneSnap.activeSceneId,
            encounter: combatSnap.encounter,
            logs: state.logs,
            activeSharedHandout: combatSnap.activeSharedHandout,
          },
          requesterId,
        );
      },
      onStateSnapshot: (snapshot, targetRequesterId) => {
        const currentSelfId = get().self?.memberId;
        if (
          targetRequesterId &&
          currentSelfId &&
          targetRequesterId !== currentSelfId
        ) {
          return;
        }
        applySnapshotToStores(snapshot);
      },
      onConnectionStateChange: (connectionState) => {
        set({ connectionState });
      },
    });

    activeTransport = transport;

    return () => {
      disposed = true;
      if (activeTransport === transport) {
        transport.disconnect();
        activeTransport = null;
      }
    };
  },

  setSelfRole: (role: MemberRole) => {
    const { campaign, self } = get();
    if (!campaign || !self || self.role === role) {
      return;
    }

    const updatedSelf: RoomParticipant = {
      ...self,
      role,
      displayName:
        role === "gm" && self.displayName.startsWith("Aventureiro")
          ? "Mestre"
          : role === "player" && self.displayName === "Mestre"
            ? "Aventureiro"
            : self.displayName,
      color:
        role === "gm"
          ? PARTICIPANT_PALETTE[0]!
          : self.color === PARTICIPANT_PALETTE[0]
            ? PARTICIPANT_PALETTE[1]!
            : self.color,
      lastSeenAt: Date.now(),
    };

    saveTabParticipant(campaign.id, updatedSelf);
    set({ self: updatedSelf });
    activeTransport?.updateSelfPresence(updatedSelf);
  },

  setSelfDisplayName: (displayName: string) => {
    const clean = displayName.trim();
    const { campaign, self } = get();
    if (!campaign || !self || clean.length === 0) {
      return;
    }

    const updatedSelf: RoomParticipant = {
      ...self,
      displayName: clean.slice(0, 28),
      lastSeenAt: Date.now(),
    };

    saveTabParticipant(campaign.id, updatedSelf);
    set({ self: updatedSelf });
    activeTransport?.updateSelfPresence(updatedSelf);
  },

  sendChatMessage: (
    text: string,
    visibility: RollVisibility,
    extraPayload?: Partial<RollLogPayload>,
  ) => {
    const clean = text.trim();
    const { campaign, self, logs } = get();
    if (!campaign || !self || clean.length === 0) {
      return;
    }

    const effectiveVisibility: RollVisibility =
      visibility === "blind" ? "gm_only" : visibility;

    const entry: RoomLogEntry = {
      id: crypto.randomUUID(),
      campaignId: campaign.id,
      authorId: self.memberId,
      authorName: self.displayName,
      authorRole: self.role,
      authorColor: self.color,
      visibility: effectiveVisibility,
      kind: "chat",
      payload: {
        ...extraPayload,
        text: clean,
      },
      createdAt: new Date().toISOString(),
    };

    const nextLogs = [...logs, entry];
    saveCampaignLogs(campaign.id, nextLogs);
    set({ logs: nextLogs });
    void upsertCampaignToSupabase(campaign);
    void insertRollLogToSupabase(entry);
    activeTransport?.broadcastLogAppend(entry);
  },

  sendRoll: (options: SendRollOptions) => {
    const { campaign, self, logs } = get();
    if (!campaign || !self) {
      return null;
    }

    const rollResult =
      options.precomputedRoll ??
      (options.isCriticalDamageRoll
        ? rollCriticalDamage(options.expression)
        : rollDice(options.expression));

    const payload: RollLogPayload = {
      rollResult,
    };
    if (options.flavor !== undefined) {
      payload.text = options.flavor;
    }
    if (options.weaponMastery !== undefined) {
      payload.weaponMastery = options.weaponMastery;
    }
    if (options.damageFormula !== undefined) {
      payload.damageFormula = options.damageFormula;
    }
    if (options.isCriticalDamageRoll) {
      payload.isCriticalDamageRoll = true;
    }
    if (options.isDamageRoll) {
      payload.isDamageRoll = true;
    }
    if (options.d20Test !== undefined) {
      payload.d20Test = options.d20Test;
    }

    const entry: RoomLogEntry = {
      id: crypto.randomUUID(),
      campaignId: campaign.id,
      authorId: self.memberId,
      authorName: options.authorOverrideName ?? self.displayName,
      authorRole: self.role,
      authorColor: self.color,
      visibility: options.visibility,
      kind: "roll",
      payload,
      createdAt: new Date().toISOString(),
    };

    const nextLogs = [...logs, entry];
    saveCampaignLogs(campaign.id, nextLogs);
    set({ logs: nextLogs });
    void insertRollLogToSupabase(entry);
    activeTransport?.broadcastLogAppend(entry);
    return entry;
  },

  rollDamageFromCard: (
    damageFormula: string,
    critical: boolean,
    visibility: RollVisibility,
    sourceLabel?: string,
  ) => {
    const baseTitle = sourceLabel ? `${sourceLabel} · Dano` : "Rolagem de Dano";
    const flavor = critical ? `${baseTitle} Crítico` : baseTitle;
    return get().sendRoll({
      expression: damageFormula,
      visibility,
      flavor,
      isCriticalDamageRoll: critical,
      isDamageRoll: true,
    });
  },

  rerollDieWithInspiration: (
    entryId: string,
    groupIndex: number,
    dieIndex: number,
  ) => {
    const { campaign, self, logs } = get();
    if (!campaign || !self) {
      return;
    }

    const target = logs.find((item) => item.id === entryId);
    if (!target || !target.payload.rollResult) {
      return;
    }

    const updatedRoll = rerollDie(
      target.payload.rollResult,
      groupIndex,
      dieIndex,
    );

    let updatedD20 = target.payload.d20Test;
    if (updatedD20) {
      let nextSucceeded = updatedD20.succeeded;
      if (updatedD20.target !== undefined) {
        if (updatedD20.kind === "attack") {
          nextSucceeded = updatedRoll.isCriticalSuccess
            ? true
            : updatedRoll.isCriticalFailure
              ? false
              : updatedRoll.total >= updatedD20.target;
        } else {
          nextSucceeded = updatedRoll.total >= updatedD20.target;
        }
      }
      updatedD20 = {
        ...updatedD20,
        ...(nextSucceeded !== undefined ? { succeeded: nextSucceeded } : {}),
      };
    }

    const updatedEntry: RoomLogEntry = {
      ...target,
      payload: {
        ...target.payload,
        rollResult: updatedRoll,
        heroicInspirationUsedBy: self.displayName,
        ...(updatedD20 !== undefined ? { d20Test: updatedD20 } : {}),
      },
    };

    const nextLogs = logs.map((item) =>
      item.id === entryId ? updatedEntry : item,
    );
    saveCampaignLogs(campaign.id, nextLogs);
    set({ logs: nextLogs });
    void updateRollLogInSupabase(updatedEntry);
    activeTransport?.broadcastLogUpdate(updatedEntry);
  },
}));
