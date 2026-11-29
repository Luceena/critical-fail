import type {
  CampaignHandout,
  EphemeralRulerState,
  MapPingEvent,
  MemberRole,
  RollVisibility,
  SceneToken,
  TacticalPointFeet,
} from "@/types";

/**
 * Roteamento dos canais privados do Realtime (modo Supabase). Puro: sem
 * React, DOM ou cliente Supabase.
 *
 * O broadcast não tem identidade verificada do remetente: quem publica em
 * cada canal é decidido pelas policies de `realtime.messages`
 * (`20261129000400_realtime_privado.sql`). Para dados do banco, a mensagem é
 * só uma notificação com ids; quem recebe relê do banco (RLS). Payload
 * completo só em eventos efêmeros (arraste, régua, ping) e no handout, que só
 * o Mestre publica no `vtt-gm-out`.
 *
 * | Canal         | Recebe (SELECT) | Publica (INSERT) |
 * |---------------|-----------------|------------------|
 * | `vtt-room`    | membro          | membro           |
 * | `vtt-gm-out`  | membro          | gm               |
 * | `vtt-gm-in`   | gm              | membro           |
 * | `vtt-gm`      | gm              | gm               |
 */

export type ChannelKind = "room" | "gmOut" | "gmIn" | "gm";

export const CHANNEL_KINDS: readonly ChannelKind[] = [
  "room",
  "gmOut",
  "gmIn",
  "gm",
];

export type CampaignTopics = Record<ChannelKind, string>;

export function topicsFor(campaignId: string): CampaignTopics {
  return {
    room: `vtt-room:${campaignId}`,
    gmOut: `vtt-gm-out:${campaignId}`,
    gmIn: `vtt-gm-in:${campaignId}`,
    gm: `vtt-gm:${campaignId}`,
  };
}

/** Canais que só o Mestre consegue ler (e por isso só ele assina). */
export function isGmOnlyChannel(kind: ChannelKind): boolean {
  return kind === "gmIn" || kind === "gm";
}

/** Mensagens que trafegam nos canais privados. */
export type PrivateWireEvent =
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
  | { type: "map:ping"; senderId: string; sceneId: string; ping: MapPingEvent }
  | { type: "log:changed"; senderId: string; logId: string }
  | { type: "character:changed"; senderId: string; characterId: string }
  | { type: "scene:changed"; senderId: string; sceneId: string }
  | { type: "scene:activated"; senderId: string; sceneId: string }
  | { type: "scene:deleted"; senderId: string; sceneId: string }
  | { type: "encounter:changed"; senderId: string }
  | { type: "handout:share"; senderId: string; handout: CampaignHandout | null }
  | { type: "members:changed"; senderId: string }
  | { type: "room:request_sync"; senderId: string };

export type PrivateWireEventType = PrivateWireEvent["type"];

/** O que o cliente quer publicar (a visibilidade do log só escolhe o canal). */
export type OutgoingEvent =
  | Omit<Extract<PrivateWireEvent, { type: "token:drag" }>, "senderId">
  | Omit<Extract<PrivateWireEvent, { type: "ruler:move" }>, "senderId">
  | Omit<Extract<PrivateWireEvent, { type: "map:ping" }>, "senderId">
  | { type: "log:changed"; logId: string; visibility: RollVisibility }
  | Omit<Extract<PrivateWireEvent, { type: "character:changed" }>, "senderId">
  | Omit<Extract<PrivateWireEvent, { type: "scene:changed" }>, "senderId">
  | Omit<Extract<PrivateWireEvent, { type: "scene:activated" }>, "senderId">
  | Omit<Extract<PrivateWireEvent, { type: "scene:deleted" }>, "senderId">
  | { type: "encounter:changed" }
  | Omit<Extract<PrivateWireEvent, { type: "handout:share" }>, "senderId">
  | { type: "members:changed" }
  | { type: "room:request_sync" };

export type HiddenTokenFootprint = Pick<SceneToken, "id" | "position" | "sizeFeet">;

export interface WireSender {
  memberId: string;
  role: MemberRole;
  /** Tokens ocultos da cena do evento (só o Mestre os conhece). */
  hiddenTokens?: readonly HiddenTokenFootprint[];
}

export interface WireMessage {
  channel: ChannelKind;
  message: PrivateWireEvent;
}

/** Ponto sobre a área (inclusive a borda) de algum token oculto? */
export function touchesHiddenToken(
  point: TacticalPointFeet,
  hiddenTokens: readonly HiddenTokenFootprint[],
): boolean {
  return hiddenTokens.some(
    (tok) =>
      point.xFeet >= tok.position.xFeet &&
      point.xFeet <= tok.position.xFeet + tok.sizeFeet &&
      point.yFeet >= tok.position.yFeet &&
      point.yFeet <= tok.position.yFeet + tok.sizeFeet,
  );
}

function routeForGm(
  event: OutgoingEvent,
  hidden: readonly HiddenTokenFootprint[],
): ChannelKind {
  switch (event.type) {
    case "token:drag":
      return hidden.some((t) => t.id === event.tokenId) ? "gm" : "room";
    case "ruler:move":
      if (!event.ruler) {
        return "room";
      }
      return touchesHiddenToken(event.ruler.fromFeet, hidden) ||
        touchesHiddenToken(event.ruler.toFeet, hidden)
        ? "gm"
        : "room";
    case "map:ping":
      return touchesHiddenToken(event.ping.pointFeet, hidden) ? "gm" : "room";
    case "log:changed":
      return event.visibility === "public" ? "room" : "gm";
    case "scene:changed":
    case "scene:activated":
    case "scene:deleted":
    case "encounter:changed":
    case "handout:share":
      return "gmOut";
    case "character:changed":
    case "members:changed":
    case "room:request_sync":
      return "room";
  }
}

function routeForPlayer(event: OutgoingEvent): ChannelKind | null {
  switch (event.type) {
    case "log:changed":
      return event.visibility === "public" ? "room" : "gmIn";
    // Só o Mestre ativa/apaga cenas e exibe handouts.
    case "scene:activated":
    case "scene:deleted":
    case "handout:share":
      return null;
    case "token:drag":
    case "ruler:move":
    case "map:ping":
    case "character:changed":
    case "scene:changed":
    case "encounter:changed":
    case "members:changed":
    case "room:request_sync":
      return "room";
  }
}

function toWire(event: OutgoingEvent, senderId: string): PrivateWireEvent {
  if (event.type === "log:changed") {
    return { type: "log:changed", senderId, logId: event.logId };
  }
  return { ...event, senderId } as PrivateWireEvent;
}

/**
 * Canal e mensagem para publicar `event`, ou `null` quando o papel do
 * remetente não publica esse evento.
 */
export function buildWireMessage(
  event: OutgoingEvent,
  sender: WireSender,
): WireMessage | null {
  const channel =
    sender.role === "gm"
      ? routeForGm(event, sender.hiddenTokens ?? [])
      : routeForPlayer(event);
  if (!channel) {
    return null;
  }
  return { channel, message: toWire(event, sender.memberId) };
}

const ACCEPTED: Record<ChannelKind, ReadonlySet<PrivateWireEventType>> = {
  room: new Set<PrivateWireEventType>([
    "token:drag",
    "ruler:move",
    "map:ping",
    "log:changed",
    "character:changed",
    "scene:changed",
    "encounter:changed",
    "members:changed",
    "room:request_sync",
  ]),
  gmOut: new Set<PrivateWireEventType>([
    "scene:changed",
    "scene:activated",
    "scene:deleted",
    "encounter:changed",
    "handout:share",
  ]),
  gmIn: new Set<PrivateWireEventType>(["log:changed"]),
  gm: new Set<PrivateWireEventType>([
    "token:drag",
    "ruler:move",
    "map:ping",
    "log:changed",
  ]),
};

/**
 * O canal pode trazer esse evento? Um jogador consegue publicar qualquer
 * coisa no `vtt-room`; quem recebe ignora o que não pertence ao canal (ex.:
 * handout ou troca de cena forjados).
 */
export function isAcceptedOnChannel(
  channel: ChannelKind,
  type: PrivateWireEventType,
): boolean {
  return ACCEPTED[channel].has(type);
}

// ---------------------------------------------------------------------------
// Validação do que chega pela rede
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isPoint(value: unknown): value is TacticalPointFeet {
  return (
    isRecord(value) &&
    typeof value.xFeet === "number" &&
    Number.isFinite(value.xFeet) &&
    typeof value.yFeet === "number" &&
    Number.isFinite(value.yFeet)
  );
}

function isRuler(value: unknown): value is EphemeralRulerState {
  return (
    isRecord(value) &&
    typeof value.memberId === "string" &&
    typeof value.authorName === "string" &&
    typeof value.color === "string" &&
    isPoint(value.fromFeet) &&
    isPoint(value.toFeet)
  );
}

function isPing(value: unknown): value is MapPingEvent {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.authorName === "string" &&
    typeof value.color === "string" &&
    isPoint(value.pointFeet) &&
    typeof value.createdAt === "number"
  );
}

function isHandout(value: unknown): value is CampaignHandout {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.content === "string"
  );
}

/** Converte o payload recebido em evento conhecido, ou `null` se malformado. */
export function parseWireEvent(raw: unknown): PrivateWireEvent | null {
  if (!isRecord(raw) || !isString(raw.senderId) || typeof raw.type !== "string") {
    return null;
  }
  const senderId = raw.senderId;
  switch (raw.type) {
    case "token:drag":
      return isString(raw.sceneId) && isString(raw.tokenId) && isPoint(raw.position)
        ? {
            type: raw.type,
            senderId,
            sceneId: raw.sceneId,
            tokenId: raw.tokenId,
            position: raw.position,
          }
        : null;
    case "ruler:move":
      return isString(raw.sceneId) && (raw.ruler === null || isRuler(raw.ruler))
        ? { type: raw.type, senderId, sceneId: raw.sceneId, ruler: raw.ruler }
        : null;
    case "map:ping":
      return isString(raw.sceneId) && isPing(raw.ping)
        ? { type: raw.type, senderId, sceneId: raw.sceneId, ping: raw.ping }
        : null;
    case "log:changed":
      return isString(raw.logId)
        ? { type: raw.type, senderId, logId: raw.logId }
        : null;
    case "character:changed":
      return isString(raw.characterId)
        ? { type: raw.type, senderId, characterId: raw.characterId }
        : null;
    case "scene:changed":
    case "scene:activated":
    case "scene:deleted":
      return isString(raw.sceneId)
        ? { type: raw.type, senderId, sceneId: raw.sceneId }
        : null;
    case "handout:share":
      return raw.handout === null || isHandout(raw.handout)
        ? { type: raw.type, senderId, handout: raw.handout }
        : null;
    case "encounter:changed":
    case "members:changed":
    case "room:request_sync":
      return { type: raw.type, senderId };
    default:
      return null;
  }
}
