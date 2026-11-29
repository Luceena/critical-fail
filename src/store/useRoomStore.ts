import { create } from "zustand";
import {
  GM_ONLY_DENIED_MESSAGE,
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
  ensureAnonymousSession,
  fetchCampaignMembersRemote,
  fetchGmEncounterRemote,
  fetchSceneRemote,
  getMyMembershipRemote,
  getRuntimeMode,
  hydrateCampaignFromSupabase,
  insertRollLogToSupabase,
  setMemberRoleRemote,
  updateMyMemberProfileRemote,
  rerollDieWithInspirationRemote,
  type RemoteMembership,
} from "@/lib/supabase";
import type {
  CampaignCharacter,
  CampaignHandout,
  CampaignMemberSummary,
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
  /** Personagem que rola (liga a rolagem à ficha para Heroic Inspiration). */
  characterId?: string;
}

export interface RoomCharacterSyncHooks {
  onRemoteCharacterUpsert: (character: CampaignCharacter) => void;
  /** O servidor consumiu a Heroic Inspiration deste personagem (reroll). */
  onInspirationConsumed?: (characterId: string) => void;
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

/** Janela do debounce da releitura de membros (presença costuma chegar em rajadas). */
export const MEMBERS_REFRESH_DEBOUNCE_MS = 400;
let membersRefreshTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * Pares `memberId:papel` vistos na presença que já motivaram uma releitura.
 * Evita buscar de novo a cada evento quando a presença anuncia um papel que o
 * banco não confirma (presença atrasada ou falsificada).
 */
const presenceAlreadyChecked = new Set<string>();

function cancelScheduledMembersRefresh(): void {
  if (membersRefreshTimer) {
    clearTimeout(membersRefreshTimer);
    membersRefreshTimer = null;
  }
}

/** Zera o estado da releitura de membros (troca de sala / testes). */
export function resetMembersRefreshState(): void {
  cancelScheduledMembersRefresh();
  presenceAlreadyChecked.clear();
}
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

/**
 * Situação do vínculo do usuário com a campanha.
 * - `local`: modo demo (papel escolhido na aba, sem verificação).
 * - `pending`: resolvendo sessão anônima e `campaign_members` no Supabase.
 * - `member`: papel confirmado pelo servidor.
 * - `not_member` / `error`: não pode entrar nesta mesa.
 */
export type MembershipStatus =
  | "local"
  | "pending"
  | "member"
  | "not_member"
  | "error";

export interface RoomNotice {
  id: string;
  text: string;
  createdAt: number;
}

const MAX_NOTICES = 3;

export interface RoomState {
  campaign: CampaignSummary | null;
  self: RoomParticipant | null;
  participants: RoomParticipant[];
  /** Membros registrados em `campaign_members` (vazio no modo demo). */
  members: CampaignMemberSummary[];
  membershipStatus: MembershipStatus;
  membershipError: string | null;
  notices: RoomNotice[];
  logs: RoomLogEntry[];
  connectionState: "connecting" | "connected" | "disconnected";
  runtimeMode: RuntimeMode;
  joinRoom: (campaignId: string) => () => void;
  /** Só no modo demo local: troca o papel desta aba. No Supabase não faz nada. */
  setDemoRole: (role: MemberRole) => void;
  /** Mestre promove/rebaixa um membro (RPC `set_member_role`). */
  setMemberRole: (memberId: string, role: MemberRole) => Promise<boolean>;
  refreshMembers: () => Promise<void>;
  /**
   * Agenda (com debounce) a releitura de `campaign_members`. Várias chamadas
   * seguidas resultam em uma única busca.
   */
  scheduleMembersRefresh: () => void;
  /**
   * Atualiza a presença da sala. No Supabase, se aparecer um memberId que não
   * está em `members` (alguém entrou depois) ou um papel diferente do
   * registrado (promoção/rebaixamento), agenda a releitura dos membros.
   * A presença só dispara a busca: a lista vem do banco, não do payload.
   */
  syncParticipants: (participants: RoomParticipant[]) => void;
  pushNotice: (text: string) => void;
  dismissNotice: (noticeId: string) => void;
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

function participantFromMember(
  member: CampaignMemberSummary,
): RoomParticipant {
  return {
    memberId: member.id,
    displayName: member.displayName,
    role: member.role,
    color: member.color,
    lastSeenAt: Date.now(),
  };
}

export const useRoomStore = create<RoomState>((set, get) => ({
  campaign: null,
  self: null,
  participants: [],
  members: [],
  membershipStatus: "local",
  membershipError: null,
  notices: [],
  logs: [],
  connectionState: "disconnected",
  runtimeMode: getRuntimeMode(),

  joinRoom: (campaignId: string) => {
    activeTransport?.disconnect();
    activeTransport = null;

    const runtimeMode = getRuntimeMode();
    let disposed = false;
    resetMembersRefreshState();

    const applySnapshotToStores = (
      snapshot: RoomStateSnapshot,
      source: "server" | "peer",
    ) => {
      if (snapshot.campaign.id !== campaignId) {
        return;
      }
      // No Supabase, o Mestre só confia no banco: de pares aceita apenas o handout em exibição.
      if (
        source === "peer" &&
        get().runtimeMode === "supabase" &&
        get().self?.role === "gm"
      ) {
        if (snapshot.activeSharedHandout !== undefined) {
          combatSyncHooks?.onRemoteHandoutShare(
            snapshot.activeSharedHandout ?? null,
          );
        }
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

    // Mestre no Supabase: relê do banco o encontro completo e a cena ativa
    // (escritas de jogadores via RPC não carregam os segredos no broadcast).
    const refreshGmStateFromServer = () => {
      const state = get();
      if (state.runtimeMode !== "supabase" || state.self?.role !== "gm") {
        return;
      }
      void fetchGmEncounterRemote(campaignId).then((encounter) => {
        if (!disposed && encounter) {
          combatSyncHooks?.onRemoteCombatUpdate(encounter);
        }
      });
      const activeSceneId = sceneSyncHooks?.getScenesSnapshot?.().activeSceneId;
      if (activeSceneId) {
        void fetchSceneRemote(activeSceneId, "gm").then((scene) => {
          if (!disposed && scene) {
            sceneSyncHooks?.onRemoteSceneUpdate(scene);
          }
        });
      }
    };

    const startTransport = (
      self: RoomParticipant,
    ): RoomTransportConnection => {
      const transport = connectRoomTransport(campaignId, self, {
        onParticipantsChange: (participants) => {
          get().syncParticipants(participants);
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
        onMembersChanged: () => {
          if (get().runtimeMode === "supabase") {
            void resolveSupabaseMembership(true);
          }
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
          if (
            get().runtimeMode === "supabase" &&
            get().self?.role === "gm"
          ) {
            refreshGmStateFromServer();
            return;
          }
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
          // No Supabase, só um Mestre (papel confirmado pelo servidor) responde;
          // sem Mestre online, cada um já hidratou do banco.
          if (state.runtimeMode === "supabase" && state.self.role !== "gm") {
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
          applySnapshotToStores(snapshot, "peer");
        },
        onConnectionStateChange: (connectionState) => {
          set({ connectionState });
        },
      });
      return transport;
    };

    const applyMembership = (membership: RemoteMembership) => {
      const self = participantFromMember(membership.member);
      saveCampaignSummary(membership.campaign);
      set((state) => ({
        campaign: membership.campaign,
        self,
        participants: state.participants.some(
          (p) => p.memberId === self.memberId,
        )
          ? state.participants.map((p) =>
              p.memberId === self.memberId ? self : p,
            )
          : [self, ...state.participants],
        membershipStatus: "member",
        membershipError: null,
      }));
      activeTransport?.updateSelfPresence(self);
      return self;
    };

    // Resolve sessão anônima + vínculo em campaign_members (fonte do papel).
    const resolveSupabaseMembership = async (refreshOnly: boolean) => {
      const session = await ensureAnonymousSession();
      if (disposed) {
        return;
      }
      if (!session.ok) {
        set({
          membershipStatus: "not_member",
          membershipError: session.needsCaptcha
            ? "Entre pela tela inicial para confirmar sua identidade."
            : session.error,
        });
        return;
      }
      const result = await getMyMembershipRemote(campaignId);
      if (disposed) {
        return;
      }
      if (!result.ok) {
        set({ membershipStatus: "error", membershipError: result.error });
        return;
      }
      if (!result.data) {
        set({
          self: null,
          membershipStatus: "not_member",
          membershipError:
            "Você não faz parte desta mesa. Peça o código de convite ao Mestre.",
        });
        return;
      }
      const previousRole = get().self?.role ?? null;
      const self = applyMembership(result.data);
      if (refreshOnly) {
        // Aviso de mudança de membros/papéis: junta com releituras da presença
        get().scheduleMembersRefresh();
      } else {
        void get().refreshMembers();
      }

      if (!refreshOnly || previousRole !== self.role) {
        const snapshot = await hydrateCampaignFromSupabase(
          campaignId,
          self.role,
        );
        if (!disposed && snapshot) {
          applySnapshotToStores(snapshot, "server");
        }
      }
      if (!refreshOnly && !disposed && !activeTransport) {
        activeTransport = startTransport(self);
      }
    };

    if (runtimeMode === "supabase") {
      set({
        campaign: null,
        self: null,
        participants: [],
        members: [],
        membershipStatus: "pending",
        membershipError: null,
        logs: [],
        connectionState: "connecting",
        runtimeMode,
      });
      void resolveSupabaseMembership(false);
    } else {
      const campaign = ensureCampaignSummary(campaignId);
      const self = getOrCreateTabParticipant(campaignId);
      set({
        campaign,
        self,
        participants: [self],
        members: [],
        membershipStatus: "local",
        membershipError: null,
        logs: loadCampaignLogs(campaignId),
        connectionState: "connecting",
        runtimeMode,
      });
      activeTransport = startTransport(self);
    }

    return () => {
      disposed = true;
      resetMembersRefreshState();
      if (activeTransport) {
        activeTransport.disconnect();
        activeTransport = null;
      }
    };
  },

  setDemoRole: (role: MemberRole) => {
    const { campaign, self, runtimeMode } = get();
    if (runtimeMode !== "local-demo") {
      return;
    }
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

  setMemberRole: async (memberId: string, role: MemberRole) => {
    const { self, runtimeMode } = get();
    if (runtimeMode !== "supabase") {
      return false;
    }
    if (!self || self.role !== "gm") {
      get().pushNotice(GM_ONLY_DENIED_MESSAGE);
      return false;
    }
    const result = await setMemberRoleRemote(memberId, role);
    if (!result.ok) {
      get().pushNotice(result.error);
      return false;
    }
    await get().refreshMembers();
    activeTransport?.broadcastMembersChanged();
    if (memberId === self.memberId && role !== self.role) {
      // O próprio Mestre se rebaixou: recarrega vínculo e estado como jogador.
      activeTransport?.disconnect();
      activeTransport = null;
      const campaignId = get().campaign?.id;
      if (campaignId) {
        get().joinRoom(campaignId);
      }
    }
    return true;
  },

  refreshMembers: async () => {
    const { campaign, runtimeMode } = get();
    if (!campaign || runtimeMode !== "supabase") {
      return;
    }
    const result = await fetchCampaignMembersRemote(campaign.id);
    if (result.ok) {
      set({ members: result.data });
    }
  },

  scheduleMembersRefresh: () => {
    if (get().runtimeMode !== "supabase") {
      return;
    }
    cancelScheduledMembersRefresh();
    membersRefreshTimer = setTimeout(() => {
      membersRefreshTimer = null;
      void get().refreshMembers();
    }, MEMBERS_REFRESH_DEBOUNCE_MS);
  },

  syncParticipants: (participants: RoomParticipant[]) => {
    set({ participants });
    const { runtimeMode, members, membershipStatus } = get();
    if (runtimeMode !== "supabase" || membershipStatus !== "member") {
      return;
    }
    const rolesById = new Map(members.map((m) => [m.id, m.role]));
    let outdated = false;
    for (const p of participants) {
      const key = `${p.memberId}:${p.role}`;
      if (rolesById.get(p.memberId) !== p.role && !presenceAlreadyChecked.has(key)) {
        presenceAlreadyChecked.add(key);
        outdated = true;
      }
    }
    if (outdated) {
      get().scheduleMembersRefresh();
    }
  },

  pushNotice: (text: string) => {
    const notice: RoomNotice = {
      id: crypto.randomUUID(),
      text,
      createdAt: Date.now(),
    };
    set((state) => ({
      notices: [...state.notices, notice].slice(-MAX_NOTICES),
    }));
  },

  dismissNotice: (noticeId: string) => {
    set((state) => ({
      notices: state.notices.filter((n) => n.id !== noticeId),
    }));
  },

  setSelfDisplayName: (displayName: string) => {
    const clean = displayName.trim();
    const { campaign, self, runtimeMode } = get();
    if (!campaign || !self || clean.length === 0) {
      return;
    }

    const updatedSelf: RoomParticipant = {
      ...self,
      displayName: clean.slice(0, 28),
      lastSeenAt: Date.now(),
    };

    if (runtimeMode === "supabase") {
      void updateMyMemberProfileRemote(self.memberId, {
        displayName: updatedSelf.displayName,
      }).then(() => get().refreshMembers());
    } else {
      saveTabParticipant(campaign.id, updatedSelf);
    }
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
    if (options.characterId !== undefined) {
      payload.characterId = options.characterId;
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
    // Heroic Inspiration: só o autor da rolagem (ou o Mestre) pode rerrolar.
    if (self.role !== "gm" && target.authorId !== self.memberId) {
      get().pushNotice("Só quem fez a rolagem pode usar Heroic Inspiration nela.");
      return;
    }

    // Supabase: o dado é rerrolado e gravado no servidor (o cliente só exibe).
    if (get().runtimeMode === "supabase") {
      void rerollDieWithInspirationRemote(entryId, groupIndex, dieIndex).then(
        (res) => {
          if (!res.ok) {
            get().pushNotice(res.error);
            return;
          }
          const { entry: serverEntry, consumedCharacterId } = res.data;
          if (consumedCharacterId) {
            characterSyncHooks?.onInspirationConsumed?.(consumedCharacterId);
          }
          set((state) => {
            const nextLogs = state.logs.map((item) =>
              item.id === serverEntry.id ? serverEntry : item,
            );
            saveCampaignLogs(serverEntry.campaignId, nextLogs);
            return { logs: nextLogs };
          });
          activeTransport?.broadcastLogUpdate(serverEntry);
        },
      );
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
    activeTransport?.broadcastLogUpdate(updatedEntry);
  },
}));
