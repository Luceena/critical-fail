import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { getRuntimeMode, getSupabaseBrowserClient } from "@/lib/supabase";
import type {
  CampaignCharacter,
  CampaignHandout,
  CampaignSummary,
  CombatEncounterState,
  EphemeralRulerState,
  MapPingEvent,
  RoomLogEntry,
  RoomParticipant,
  RoomStateSnapshot,
  RuntimeMode,
  TacticalPointFeet,
  TacticalScene,
} from "@/types";
import {
  STORAGE_EVENTS,
  loadCampaignCharacters,
  loadCampaignEncounter,
  loadCampaignLogs,
  loadCampaignScenes,
  readPresenceSnapshot,
  writePresenceSnapshot,
} from "./localStorageRepo";
import {
  buildWireMessage,
  isAcceptedOnChannel,
  isGmOnlyChannel,
  parseWireEvent,
  topicsFor,
  CHANNEL_KINDS,
  type ChannelKind,
  type HiddenTokenFootprint,
  type OutgoingEvent,
  type PrivateWireEvent,
} from "./channelRouting";

/** Intervalo obrigatório de throttle (~60ms = ~16 updates/s) para eventos efêmeros de drag/régua. */
export const REALTIME_DRAG_THROTTLE_MS = 60;

export function createThrottledEmitter<T>(
  fn: (payload: T) => void,
  intervalMs = REALTIME_DRAG_THROTTLE_MS,
): (payload: T) => void {
  let lastCall = 0;
  let trailingTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingPayload: T | null = null;

  return (payload: T) => {
    const now = Date.now();
    const elapsed = now - lastCall;

    if (elapsed >= intervalMs) {
      if (trailingTimer) {
        clearTimeout(trailingTimer);
        trailingTimer = null;
      }
      lastCall = now;
      fn(payload);
      return;
    }

    pendingPayload = payload;
    if (!trailingTimer) {
      trailingTimer = setTimeout(() => {
        trailingTimer = null;
        lastCall = Date.now();
        if (pendingPayload !== null) {
          fn(pendingPayload);
          pendingPayload = null;
        }
      }, intervalMs - elapsed);
    }
  };
}

export type RoomWireEvent =
  | { type: "presence:hello"; senderId: string; participant: RoomParticipant }
  | { type: "presence:ack"; senderId: string; participant: RoomParticipant }
  | { type: "presence:update"; senderId: string; participant: RoomParticipant }
  | { type: "presence:leave"; senderId: string; memberId: string }
  // Aviso de que papéis/membros mudaram: quem recebe relê do servidor (não confia no payload)
  | { type: "members:changed"; senderId: string }
  | { type: "log:append"; senderId: string; entry: RoomLogEntry }
  | { type: "log:update"; senderId: string; entry: RoomLogEntry }
  | { type: "campaign:update"; senderId: string; campaign: CampaignSummary }
  | {
      type: "character:upsert";
      senderId: string;
      character: CampaignCharacter;
    }
  | { type: "character:delete"; senderId: string; characterId: string }
  // Eventos efêmeros de mapa tático (60ms throttle, sem escrita em banco/localStorage)
  | {
      type: "token:drag";
      senderId: string;
      sceneId: string;
      tokenId: string;
      position: TacticalPointFeet;
    }
  | {
      type: "ruler:move";
      senderId: string;
      sceneId: string;
      ruler: EphemeralRulerState | null;
    }
  | {
      type: "map:ping";
      senderId: string;
      sceneId: string;
      ping: MapPingEvent;
    }
  // Eventos definitivos de cena (commit)
  | { type: "scene:update"; senderId: string; scene: TacticalScene }
  | { type: "scene:activate"; senderId: string; sceneId: string }
  | { type: "scene:delete"; senderId: string; sceneId: string }
  // Eventos de Combate / Iniciativa e Handouts (Fase 5)
  | {
      type: "combat:update";
      senderId: string;
      encounter: CombatEncounterState;
    }
  | {
      type: "handout:share";
      senderId: string;
      handout: CampaignHandout | null;
    }
  // Handshake de sincronização para quem entra atrasado ou recarrega a página (F5)
  | {
      type: "room:request_sync";
      senderId: string;
      requesterId: string;
    }
  | {
      type: "room:state_snapshot";
      senderId: string;
      targetRequesterId?: string;
      snapshot: RoomStateSnapshot;
    };

export interface RoomTransportHandlers {
  onParticipantsChange: (participants: RoomParticipant[]) => void;
  onLogAppend: (entry: RoomLogEntry) => void;
  onLogUpdate: (entry: RoomLogEntry) => void;
  onCampaignUpdate: (campaign: CampaignSummary) => void;
  onMembersChanged?: () => void;
  onCharacterUpsert?: (character: CampaignCharacter) => void;
  onCharacterDelete?: (characterId: string) => void;
  onTokenDrag?: (
    sceneId: string,
    tokenId: string,
    position: TacticalPointFeet,
  ) => void;
  onRulerMove?: (
    senderId: string,
    sceneId: string,
    ruler: EphemeralRulerState | null,
  ) => void;
  onMapPing?: (sceneId: string, ping: MapPingEvent) => void;
  onSceneUpdate?: (scene: TacticalScene) => void;
  onSceneActivate?: (sceneId: string) => void;
  onSceneDelete?: (sceneId: string) => void;
  onCombatUpdate?: (encounter: CombatEncounterState) => void;
  onHandoutShare?: (handout: CampaignHandout | null) => void;
  onSyncRequested?: (requesterId: string) => void;
  onStateSnapshot?: (
    snapshot: RoomStateSnapshot,
    targetRequesterId?: string,
  ) => void;
  // Notificações do modo Supabase: quem recebe relê do banco.
  onLogChanged?: (logId: string) => void;
  onCharacterChanged?: (characterId: string) => void;
  onSceneChanged?: (sceneId: string) => void;
  onEncounterChanged?: () => void;
  onConnectionStateChange: (
    state: "connecting" | "connected" | "disconnected",
  ) => void;
}

export interface RoomTransportOptions {
  /**
   * Tokens ocultos da cena (só o Mestre os tem). No Supabase, decidem se o
   * arraste, a régua e o ping do Mestre vão pelo `vtt-gm` em vez do `vtt-room`.
   */
  getHiddenTokens?: (sceneId: string) => readonly HiddenTokenFootprint[];
}

export interface RoomTransportConnection {
  readonly mode: RuntimeMode;
  updateSelfPresence: (participant: RoomParticipant) => void;
  broadcastLogAppend: (entry: RoomLogEntry) => void;
  broadcastLogUpdate: (entry: RoomLogEntry) => void;
  broadcastCampaignUpdate: (campaign: CampaignSummary) => void;
  broadcastMembersChanged: () => void;
  broadcastCharacterUpsert: (character: CampaignCharacter) => void;
  broadcastCharacterDelete: (characterId: string) => void;
  broadcastTokenDragThrottled: (
    sceneId: string,
    tokenId: string,
    position: TacticalPointFeet,
  ) => void;
  broadcastRulerMoveThrottled: (
    sceneId: string,
    ruler: EphemeralRulerState | null,
  ) => void;
  broadcastMapPing: (sceneId: string, ping: MapPingEvent) => void;
  broadcastSceneUpdate: (scene: TacticalScene) => void;
  broadcastSceneActivate: (sceneId: string) => void;
  broadcastSceneDelete: (sceneId: string) => void;
  broadcastCombatUpdate: (encounter: CombatEncounterState) => void;
  broadcastHandoutShare: (handout: CampaignHandout | null) => void;
  requestRoomSync: () => void;
  broadcastStateSnapshot: (
    snapshot: RoomStateSnapshot,
    targetRequesterId?: string,
  ) => void;
  disconnect: () => void;
}

function isParticipantRecord(value: unknown): value is RoomParticipant {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.memberId === "string" &&
    typeof candidate.displayName === "string" &&
    (candidate.role === "gm" || candidate.role === "player") &&
    typeof candidate.color === "string"
  );
}

const HEARTBEAT_MS = 8000;
const STALE_PEER_MS = 25000;

function dispatchIncomingEvent(
  event: RoomWireEvent,
  handlers: RoomTransportHandlers,
): void {
  switch (event.type) {
    case "log:append":
      handlers.onLogAppend(event.entry);
      break;
    case "log:update":
      handlers.onLogUpdate(event.entry);
      break;
    case "campaign:update":
      handlers.onCampaignUpdate(event.campaign);
      break;
    case "members:changed":
      handlers.onMembersChanged?.();
      break;
    case "character:upsert":
      handlers.onCharacterUpsert?.(event.character);
      break;
    case "character:delete":
      handlers.onCharacterDelete?.(event.characterId);
      break;
    case "token:drag":
      handlers.onTokenDrag?.(event.sceneId, event.tokenId, event.position);
      break;
    case "ruler:move":
      handlers.onRulerMove?.(event.senderId, event.sceneId, event.ruler);
      break;
    case "map:ping":
      handlers.onMapPing?.(event.sceneId, event.ping);
      break;
    case "scene:update":
      handlers.onSceneUpdate?.(event.scene);
      break;
    case "scene:activate":
      handlers.onSceneActivate?.(event.sceneId);
      break;
    case "scene:delete":
      handlers.onSceneDelete?.(event.sceneId);
      break;
    case "combat:update":
      handlers.onCombatUpdate?.(event.encounter);
      break;
    case "handout:share":
      handlers.onHandoutShare?.(event.handout);
      break;
    case "room:request_sync":
      handlers.onSyncRequested?.(event.requesterId);
      break;
    case "room:state_snapshot":
      handlers.onStateSnapshot?.(event.snapshot, event.targetRequesterId);
      break;
    default:
      break;
  }
}

/**
 * Conecta a uma sala de campanha usando Supabase Realtime (`"supabase"`, canais
 * privados) ou fallback automático via `BroadcastChannel` + `localStorage`
 * (`"local-demo"`, payloads completos como antes).
 *
 * No Supabase, os canais dependem do papel: reconecte ao mudar de papel.
 */
export function connectRoomTransport(
  campaignId: string,
  initialSelf: RoomParticipant,
  handlers: RoomTransportHandlers,
  options: RoomTransportOptions = {},
): RoomTransportConnection {
  const mode = getRuntimeMode();
  const supabase = getSupabaseBrowserClient();

  if (mode === "supabase" && supabase) {
    return connectSupabaseTransport(
      supabase,
      campaignId,
      initialSelf,
      handlers,
      options,
    );
  }

  return connectLocalDemoTransport(campaignId, initialSelf, handlers);
}

function buildSharedSenders(
  getSenderId: () => string,
  rawSend: (event: RoomWireEvent) => void,
) {
  const emitTokenDrag = createThrottledEmitter<{
    sceneId: string;
    tokenId: string;
    position: TacticalPointFeet;
  }>(({ sceneId, tokenId, position }) => {
    rawSend({
      type: "token:drag",
      senderId: getSenderId(),
      sceneId,
      tokenId,
      position,
    });
  }, REALTIME_DRAG_THROTTLE_MS);

  const emitRulerMove = createThrottledEmitter<{
    sceneId: string;
    ruler: EphemeralRulerState | null;
  }>(({ sceneId, ruler }) => {
    rawSend({
      type: "ruler:move",
      senderId: getSenderId(),
      sceneId,
      ruler,
    });
  }, REALTIME_DRAG_THROTTLE_MS);

  return {
    broadcastLogAppend(entry: RoomLogEntry) {
      rawSend({ type: "log:append", senderId: getSenderId(), entry });
    },
    broadcastLogUpdate(entry: RoomLogEntry) {
      rawSend({ type: "log:update", senderId: getSenderId(), entry });
    },
    broadcastCampaignUpdate(campaign: CampaignSummary) {
      rawSend({ type: "campaign:update", senderId: getSenderId(), campaign });
    },
    broadcastMembersChanged() {
      rawSend({ type: "members:changed", senderId: getSenderId() });
    },
    broadcastCharacterUpsert(character: CampaignCharacter) {
      rawSend({ type: "character:upsert", senderId: getSenderId(), character });
    },
    broadcastCharacterDelete(characterId: string) {
      rawSend({
        type: "character:delete",
        senderId: getSenderId(),
        characterId,
      });
    },
    broadcastTokenDragThrottled(
      sceneId: string,
      tokenId: string,
      position: TacticalPointFeet,
    ) {
      emitTokenDrag({ sceneId, tokenId, position });
    },
    broadcastRulerMoveThrottled(
      sceneId: string,
      ruler: EphemeralRulerState | null,
    ) {
      emitRulerMove({ sceneId, ruler });
    },
    broadcastMapPing(sceneId: string, ping: MapPingEvent) {
      rawSend({ type: "map:ping", senderId: getSenderId(), sceneId, ping });
    },
    broadcastSceneUpdate(scene: TacticalScene) {
      rawSend({ type: "scene:update", senderId: getSenderId(), scene });
    },
    broadcastSceneActivate(sceneId: string) {
      rawSend({ type: "scene:activate", senderId: getSenderId(), sceneId });
    },
    broadcastSceneDelete(sceneId: string) {
      rawSend({ type: "scene:delete", senderId: getSenderId(), sceneId });
    },
    broadcastCombatUpdate(encounter: CombatEncounterState) {
      rawSend({ type: "combat:update", senderId: getSenderId(), encounter });
    },
    broadcastHandoutShare(handout: CampaignHandout | null) {
      rawSend({ type: "handout:share", senderId: getSenderId(), handout });
    },
    requestRoomSync() {
      const senderId = getSenderId();
      rawSend({
        type: "room:request_sync",
        senderId,
        requesterId: senderId,
      });
    },
    broadcastStateSnapshot(
      snapshot: RoomStateSnapshot,
      targetRequesterId?: string,
    ) {
      rawSend({
        type: "room:state_snapshot",
        senderId: getSenderId(),
        ...(targetRequesterId !== undefined ? { targetRequesterId } : {}),
        snapshot,
      });
    },
  };
}

const WIRE_EVENT = "room_event";

function dispatchPrivateEvent(
  event: PrivateWireEvent,
  handlers: RoomTransportHandlers,
): void {
  switch (event.type) {
    case "token:drag":
      handlers.onTokenDrag?.(event.sceneId, event.tokenId, event.position);
      break;
    case "ruler:move":
      handlers.onRulerMove?.(event.senderId, event.sceneId, event.ruler);
      break;
    case "map:ping":
      handlers.onMapPing?.(event.sceneId, event.ping);
      break;
    case "log:changed":
      handlers.onLogChanged?.(event.logId);
      break;
    case "character:changed":
      handlers.onCharacterChanged?.(event.characterId);
      break;
    case "scene:changed":
      handlers.onSceneChanged?.(event.sceneId);
      break;
    case "scene:activated":
      handlers.onSceneActivate?.(event.sceneId);
      break;
    case "scene:deleted":
      handlers.onSceneDelete?.(event.sceneId);
      break;
    case "encounter:changed":
      handlers.onEncounterChanged?.();
      break;
    case "handout:share":
      handlers.onHandoutShare?.(event.handout);
      break;
    case "members:changed":
      handlers.onMembersChanged?.();
      break;
    case "room:request_sync":
      handlers.onSyncRequested?.(event.senderId);
      break;
  }
}

/**
 * Modo Supabase: canais privados `vtt-room`, `vtt-gm-out` (todos) e
 * `vtt-gm-in`, `vtt-gm` (só o Mestre). Dados do banco viajam como
 * notificação (ids); o remetente grava no banco antes de chamar o envio.
 */
function connectSupabaseTransport(
  supabase: SupabaseClient,
  campaignId: string,
  initialSelf: RoomParticipant,
  handlers: RoomTransportHandlers,
  options: RoomTransportOptions,
): RoomTransportConnection {
  let currentSelf = { ...initialSelf, lastSeenAt: Date.now() };
  const topics = topicsFor(campaignId);
  const subscribedKinds = CHANNEL_KINDS.filter(
    (kind) => initialSelf.role === "gm" || !isGmOnlyChannel(kind),
  );
  const channels = new Map<ChannelKind, RealtimeChannel>();
  /** Canais só para envio REST (o jogador publica no `vtt-gm-in` sem assinar). */
  const restChannels = new Map<ChannelKind, RealtimeChannel>();
  let disposed = false;
  handlers.onConnectionStateChange("connecting");

  const syncPresenceState = () => {
    const room = channels.get("room");
    if (!room) {
      return;
    }
    const list: RoomParticipant[] = [];
    for (const metas of Object.values(room.presenceState())) {
      for (const meta of metas) {
        if (isParticipantRecord(meta)) {
          list.push(meta);
        }
      }
    }
    if (!list.some((p) => p.memberId === currentSelf.memberId)) {
      list.unshift(currentSelf);
    }
    handlers.onParticipantsChange(list);
  };

  const receive = (kind: ChannelKind, raw: unknown) => {
    const event = parseWireEvent(raw);
    if (!event || event.senderId === currentSelf.memberId) {
      return;
    }
    // Qualquer membro publica no vtt-room: ignora o que não pertence ao canal.
    if (!isAcceptedOnChannel(kind, event.type)) {
      return;
    }
    dispatchPrivateEvent(event, handlers);
  };

  const restChannel = (kind: ChannelKind): RealtimeChannel => {
    const existing = restChannels.get(kind);
    if (existing) {
      return existing;
    }
    const created = supabase.channel(topics[kind], {
      config: { private: true },
    });
    restChannels.set(kind, created);
    return created;
  };

  const publish = (event: OutgoingEvent) => {
    if (disposed) {
      return;
    }
    const hiddenTokens =
      currentSelf.role === "gm" && "sceneId" in event
        ? (options.getHiddenTokens?.(event.sceneId) ?? [])
        : [];
    const built = buildWireMessage(event, {
      memberId: currentSelf.memberId,
      role: currentSelf.role,
      hiddenTokens,
    });
    if (!built) {
      return;
    }
    const joined = channels.get(built.channel);
    if (joined && joined.state === "joined") {
      void joined.send({
        type: "broadcast",
        event: WIRE_EVENT,
        payload: built.message,
      });
      return;
    }
    // Canal não assinado (jogador → vtt-gm-in) ou ainda conectando: REST.
    void restChannel(built.channel)
      .httpSend(WIRE_EVENT, built.message)
      .catch(() => {
        // Notificação perdida: a próxima hidratação corrige.
      });
  };

  for (const kind of subscribedKinds) {
    const channel = supabase.channel(topics[kind], {
      config: {
        private: true,
        broadcast: { self: false },
        ...(kind === "room" ? { presence: { key: initialSelf.memberId } } : {}),
      },
    });
    channels.set(kind, channel);
    channel.on("broadcast", { event: WIRE_EVENT }, ({ payload }) => {
      receive(kind, payload);
    });
    if (kind === "room") {
      channel.on("presence", { event: "sync" }, syncPresenceState);
    }
    channel.subscribe((status) => {
      if (kind !== "room") {
        return;
      }
      if (status === "SUBSCRIBED") {
        handlers.onConnectionStateChange("connected");
        void channel.track(currentSelf);
        publish({ type: "room:request_sync" });
      } else if (status === "CLOSED" || status === "CHANNEL_ERROR") {
        handlers.onConnectionStateChange("disconnected");
      }
    });
  }

  const emitTokenDrag = createThrottledEmitter<{
    sceneId: string;
    tokenId: string;
    position: TacticalPointFeet;
  }>((payload) => publish({ type: "token:drag", ...payload }));
  const emitRulerMove = createThrottledEmitter<{
    sceneId: string;
    ruler: EphemeralRulerState | null;
  }>((payload) => publish({ type: "ruler:move", ...payload }));

  return {
    mode: "supabase",
    updateSelfPresence(participant) {
      currentSelf = { ...participant, lastSeenAt: Date.now() };
      void channels.get("room")?.track(currentSelf);
      syncPresenceState();
    },
    broadcastLogAppend(entry) {
      publish({ type: "log:changed", logId: entry.id, visibility: entry.visibility });
    },
    broadcastLogUpdate(entry) {
      publish({ type: "log:changed", logId: entry.id, visibility: entry.visibility });
    },
    // A campanha é relida do banco na hidratação; não há aviso próprio.
    broadcastCampaignUpdate() {},
    broadcastMembersChanged() {
      publish({ type: "members:changed" });
    },
    broadcastCharacterUpsert(character) {
      publish({ type: "character:changed", characterId: character.id });
    },
    broadcastCharacterDelete(characterId) {
      publish({ type: "character:changed", characterId });
    },
    broadcastTokenDragThrottled(sceneId, tokenId, position) {
      emitTokenDrag({ sceneId, tokenId, position });
    },
    broadcastRulerMoveThrottled(sceneId, ruler) {
      emitRulerMove({ sceneId, ruler });
    },
    broadcastMapPing(sceneId, ping) {
      publish({ type: "map:ping", sceneId, ping });
    },
    broadcastSceneUpdate(scene) {
      publish({ type: "scene:changed", sceneId: scene.id });
    },
    broadcastSceneActivate(sceneId) {
      publish({ type: "scene:activated", sceneId });
    },
    broadcastSceneDelete(sceneId) {
      publish({ type: "scene:deleted", sceneId });
    },
    broadcastCombatUpdate() {
      publish({ type: "encounter:changed" });
    },
    broadcastHandoutShare(handout) {
      publish({ type: "handout:share", handout });
    },
    requestRoomSync() {
      publish({ type: "room:request_sync" });
    },
    // Sem snapshot no Supabase: cada um hidrata do banco. O Mestre responde
    // ao pedido de sincronização só com o handout (broadcastHandoutShare).
    broadcastStateSnapshot() {},
    disconnect() {
      disposed = true;
      void channels.get("room")?.untrack();
      for (const channel of [...channels.values(), ...restChannels.values()]) {
        void supabase.removeChannel(channel);
      }
      channels.clear();
      restChannels.clear();
      handlers.onConnectionStateChange("disconnected");
    },
  };
}

function connectLocalDemoTransport(
  campaignId: string,
  initialSelf: RoomParticipant,
  handlers: RoomTransportHandlers,
): RoomTransportConnection {
  let currentSelf: RoomParticipant = {
    ...initialSelf,
    lastSeenAt: Date.now(),
  };

  const peers = new Map<string, RoomParticipant>();
  for (const snapshotPeer of readPresenceSnapshot(campaignId, STALE_PEER_MS)) {
    if (snapshotPeer.memberId !== currentSelf.memberId) {
      peers.set(snapshotPeer.memberId, snapshotPeer);
    }
  }
  peers.set(currentSelf.memberId, currentSelf);

  const emitParticipants = () => {
    const now = Date.now();
    for (const [id, peer] of peers.entries()) {
      if (id !== currentSelf.memberId && now - peer.lastSeenAt > STALE_PEER_MS) {
        peers.delete(id);
      }
    }
    peers.set(currentSelf.memberId, currentSelf);
    const ordered = Array.from(peers.values()).sort((a, b) => {
      if (a.role !== b.role) {
        return a.role === "gm" ? -1 : 1;
      }
      return a.displayName.localeCompare(b.displayName, "pt-BR");
    });
    writePresenceSnapshot(campaignId, ordered);
    handlers.onParticipantsChange(ordered);
  };

  const bc =
    typeof BroadcastChannel !== "undefined"
      ? new BroadcastChannel(`tabletop-vtt:room:${campaignId}`)
      : null;

  const post = (event: RoomWireEvent) => {
    bc?.postMessage(event);
  };

  if (bc) {
    bc.onmessage = (msg: MessageEvent<RoomWireEvent>) => {
      const event = msg.data;
      if (!event || event.senderId === currentSelf.memberId) {
        return;
      }

      if (event.type === "presence:hello") {
        peers.set(event.participant.memberId, {
          ...event.participant,
          lastSeenAt: Date.now(),
        });
        emitParticipants();
        post({
          type: "presence:ack",
          senderId: currentSelf.memberId,
          participant: { ...currentSelf, lastSeenAt: Date.now() },
        });
        return;
      }

      if (event.type === "presence:ack" || event.type === "presence:update") {
        peers.set(event.participant.memberId, {
          ...event.participant,
          lastSeenAt: Date.now(),
        });
        emitParticipants();
        return;
      }

      if (event.type === "presence:leave") {
        peers.delete(event.memberId);
        handlers.onRulerMove?.(event.memberId, "", null);
        emitParticipants();
        return;
      }

      dispatchIncomingEvent(event, handlers);
    };
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key === `${STORAGE_EVENTS.logsPrefix}${campaignId}`) {
      const freshLogs = loadCampaignLogs(campaignId);
      const latest = freshLogs[freshLogs.length - 1];
      if (latest && latest.authorId !== currentSelf.memberId) {
        handlers.onLogAppend(latest);
      }
    } else if (
      event.key === `${STORAGE_EVENTS.charactersPrefix}${campaignId}`
    ) {
      const freshChars = loadCampaignCharacters(campaignId);
      for (const ch of freshChars) {
        handlers.onCharacterUpsert?.(ch);
      }
    } else if (event.key === `${STORAGE_EVENTS.scenesPrefix}${campaignId}`) {
      const freshScenes = loadCampaignScenes(campaignId);
      for (const sc of freshScenes) {
        handlers.onSceneUpdate?.(sc);
      }
    } else if (
      event.key === `${STORAGE_EVENTS.activeScenePrefix}${campaignId}` &&
      event.newValue
    ) {
      handlers.onSceneActivate?.(event.newValue);
    } else if (event.key === `${STORAGE_EVENTS.encounterPrefix}${campaignId}`) {
      handlers.onCombatUpdate?.(loadCampaignEncounter(campaignId));
    }
  };

  const announceLeave = () => {
    peers.delete(currentSelf.memberId);
    writePresenceSnapshot(campaignId, Array.from(peers.values()));
    post({
      type: "presence:leave",
      senderId: currentSelf.memberId,
      memberId: currentSelf.memberId,
    });
  };

  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", announceLeave);
    window.addEventListener("beforeunload", announceLeave);
  }

  handlers.onConnectionStateChange("connected");
  emitParticipants();
  post({
    type: "presence:hello",
    senderId: currentSelf.memberId,
    participant: currentSelf,
  });
  post({
    type: "room:request_sync",
    senderId: currentSelf.memberId,
    requesterId: currentSelf.memberId,
  });

  const heartbeatTimer = setInterval(() => {
    currentSelf = { ...currentSelf, lastSeenAt: Date.now() };
    emitParticipants();
    post({
      type: "presence:update",
      senderId: currentSelf.memberId,
      participant: currentSelf,
    });
  }, HEARTBEAT_MS);

  const shared = buildSharedSenders(() => currentSelf.memberId, post);

  return {
    mode: "local-demo",
    ...shared,
    updateSelfPresence(participant) {
      currentSelf = { ...participant, lastSeenAt: Date.now() };
      emitParticipants();
      post({
        type: "presence:update",
        senderId: currentSelf.memberId,
        participant: currentSelf,
      });
    },
    disconnect() {
      clearInterval(heartbeatTimer);
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener("pagehide", announceLeave);
        window.removeEventListener("beforeunload", announceLeave);
      }
      announceLeave();
      bc?.close();
      handlers.onConnectionStateChange("disconnected");
    },
  };
}
