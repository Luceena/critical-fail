import type { RealtimeChannel } from "@supabase/supabase-js";
import { getRuntimeMode, getSupabaseBrowserClient } from "@/lib/supabase";
import type {
  CampaignCharacter,
  CampaignSummary,
  RoomLogEntry,
  RoomParticipant,
  RuntimeMode,
} from "@/types";
import {
  STORAGE_EVENTS,
  loadCampaignCharacters,
  loadCampaignLogs,
  readPresenceSnapshot,
  writePresenceSnapshot,
} from "./localStorageRepo";

export type RoomWireEvent =
  | { type: "presence:hello"; senderId: string; participant: RoomParticipant }
  | { type: "presence:ack"; senderId: string; participant: RoomParticipant }
  | { type: "presence:update"; senderId: string; participant: RoomParticipant }
  | { type: "presence:leave"; senderId: string; memberId: string }
  | { type: "log:append"; senderId: string; entry: RoomLogEntry }
  | { type: "log:update"; senderId: string; entry: RoomLogEntry }
  | { type: "campaign:update"; senderId: string; campaign: CampaignSummary }
  | {
      type: "character:upsert";
      senderId: string;
      character: CampaignCharacter;
    }
  | { type: "character:delete"; senderId: string; characterId: string };

export interface RoomTransportHandlers {
  onParticipantsChange: (participants: RoomParticipant[]) => void;
  onLogAppend: (entry: RoomLogEntry) => void;
  onLogUpdate: (entry: RoomLogEntry) => void;
  onCampaignUpdate: (campaign: CampaignSummary) => void;
  onCharacterUpsert?: (character: CampaignCharacter) => void;
  onCharacterDelete?: (characterId: string) => void;
  onConnectionStateChange: (
    state: "connecting" | "connected" | "disconnected",
  ) => void;
}

export interface RoomTransportConnection {
  readonly mode: RuntimeMode;
  updateSelfPresence: (participant: RoomParticipant) => void;
  broadcastLogAppend: (entry: RoomLogEntry) => void;
  broadcastLogUpdate: (entry: RoomLogEntry) => void;
  broadcastCampaignUpdate: (campaign: CampaignSummary) => void;
  broadcastCharacterUpsert: (character: CampaignCharacter) => void;
  broadcastCharacterDelete: (characterId: string) => void;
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

/**
 * Conecta a uma sala de campanha usando Supabase Realtime (`"supabase"`) ou
 * fallback automático via `BroadcastChannel` + `localStorage` (`"local-demo"`).
 */
export function connectRoomTransport(
  campaignId: string,
  initialSelf: RoomParticipant,
  handlers: RoomTransportHandlers,
): RoomTransportConnection {
  const mode = getRuntimeMode();
  const supabase = getSupabaseBrowserClient();

  if (mode === "supabase" && supabase) {
    return connectSupabaseTransport(
      supabase.channel(`vtt-room:${campaignId}`, {
        config: {
          broadcast: { self: false },
          presence: { key: initialSelf.memberId },
        },
      }),
      initialSelf,
      handlers,
    );
  }

  return connectLocalDemoTransport(campaignId, initialSelf, handlers);
}

function connectSupabaseTransport(
  channel: RealtimeChannel,
  initialSelf: RoomParticipant,
  handlers: RoomTransportHandlers,
): RoomTransportConnection {
  let currentSelf = { ...initialSelf, lastSeenAt: Date.now() };
  handlers.onConnectionStateChange("connecting");

  const syncPresenceState = () => {
    const rawState = channel.presenceState();
    const list: RoomParticipant[] = [];

    for (const metas of Object.values(rawState)) {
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

  channel
    .on("presence", { event: "sync" }, syncPresenceState)
    .on("broadcast", { event: "room_event" }, ({ payload }) => {
      const event = payload as RoomWireEvent | undefined;
      if (!event || event.senderId === currentSelf.memberId) {
        return;
      }
      if (event.type === "log:append") {
        handlers.onLogAppend(event.entry);
      } else if (event.type === "log:update") {
        handlers.onLogUpdate(event.entry);
      } else if (event.type === "campaign:update") {
        handlers.onCampaignUpdate(event.campaign);
      } else if (event.type === "character:upsert") {
        handlers.onCharacterUpsert?.(event.character);
      } else if (event.type === "character:delete") {
        handlers.onCharacterDelete?.(event.characterId);
      }
    })
    .subscribe((status) => {
      if (status === "SUBSCRIBED") {
        handlers.onConnectionStateChange("connected");
        void channel.track(currentSelf);
      } else if (status === "CLOSED" || status === "CHANNEL_ERROR") {
        handlers.onConnectionStateChange("disconnected");
      }
    });

  const sendWireEvent = (event: RoomWireEvent) => {
    void channel.send({
      type: "broadcast",
      event: "room_event",
      payload: event,
    });
  };

  return {
    mode: "supabase",
    updateSelfPresence(participant) {
      currentSelf = { ...participant, lastSeenAt: Date.now() };
      void channel.track(currentSelf);
      syncPresenceState();
    },
    broadcastLogAppend(entry) {
      sendWireEvent({
        type: "log:append",
        senderId: currentSelf.memberId,
        entry,
      });
    },
    broadcastLogUpdate(entry) {
      sendWireEvent({
        type: "log:update",
        senderId: currentSelf.memberId,
        entry,
      });
    },
    broadcastCampaignUpdate(campaign) {
      sendWireEvent({
        type: "campaign:update",
        senderId: currentSelf.memberId,
        campaign,
      });
    },
    broadcastCharacterUpsert(character) {
      sendWireEvent({
        type: "character:upsert",
        senderId: currentSelf.memberId,
        character,
      });
    },
    broadcastCharacterDelete(characterId) {
      sendWireEvent({
        type: "character:delete",
        senderId: currentSelf.memberId,
        characterId,
      });
    },
    disconnect() {
      void channel.untrack();
      void channel.unsubscribe();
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

      switch (event.type) {
        case "presence:hello": {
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
          break;
        }
        case "presence:ack":
        case "presence:update": {
          peers.set(event.participant.memberId, {
            ...event.participant,
            lastSeenAt: Date.now(),
          });
          emitParticipants();
          break;
        }
        case "presence:leave": {
          peers.delete(event.memberId);
          emitParticipants();
          break;
        }
        case "log:append": {
          handlers.onLogAppend(event.entry);
          break;
        }
        case "log:update": {
          handlers.onLogUpdate(event.entry);
          break;
        }
        case "campaign:update": {
          handlers.onCampaignUpdate(event.campaign);
          break;
        }
        case "character:upsert": {
          handlers.onCharacterUpsert?.(event.character);
          break;
        }
        case "character:delete": {
          handlers.onCharacterDelete?.(event.characterId);
          break;
        }
      }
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

  const heartbeatTimer = setInterval(() => {
    currentSelf = { ...currentSelf, lastSeenAt: Date.now() };
    emitParticipants();
    post({
      type: "presence:update",
      senderId: currentSelf.memberId,
      participant: currentSelf,
    });
  }, HEARTBEAT_MS);

  return {
    mode: "local-demo",
    updateSelfPresence(participant) {
      currentSelf = { ...participant, lastSeenAt: Date.now() };
      emitParticipants();
      post({
        type: "presence:update",
        senderId: currentSelf.memberId,
        participant: currentSelf,
      });
    },
    broadcastLogAppend(entry) {
      post({
        type: "log:append",
        senderId: currentSelf.memberId,
        entry,
      });
    },
    broadcastLogUpdate(entry) {
      post({
        type: "log:update",
        senderId: currentSelf.memberId,
        entry,
      });
    },
    broadcastCampaignUpdate(campaign) {
      post({
        type: "campaign:update",
        senderId: currentSelf.memberId,
        campaign,
      });
    },
    broadcastCharacterUpsert(character) {
      post({
        type: "character:upsert",
        senderId: currentSelf.memberId,
        character,
      });
    },
    broadcastCharacterDelete(characterId) {
      post({
        type: "character:delete",
        senderId: currentSelf.memberId,
        characterId,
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
