import { describe, expect, it } from "vitest";
import type { EphemeralRulerState, MapPingEvent, SceneToken } from "@/types";
import {
  buildWireMessage,
  isAcceptedOnChannel,
  isGmOnlyChannel,
  parseWireEvent,
  topicsFor,
  type ChannelKind,
  type OutgoingEvent,
  type WireSender,
} from "./channelRouting";

const HIDDEN: Pick<SceneToken, "id" | "position" | "sizeFeet">[] = [
  // Ocupa de (20, 20) a (30, 30): token Grande (10 ft)
  { id: "tok-oculto", position: { xFeet: 20, yFeet: 20 }, sizeFeet: 10 },
];

const GM: WireSender = { memberId: "m-gm", role: "gm", hiddenTokens: HIDDEN };
const PLAYER: WireSender = { memberId: "m-lyra", role: "player" };

function ruler(
  from: [number, number],
  to: [number, number],
): EphemeralRulerState {
  return {
    memberId: "m-gm",
    authorName: "Mestre",
    color: "#f59e0b",
    fromFeet: { xFeet: from[0], yFeet: from[1] },
    toFeet: { xFeet: to[0], yFeet: to[1] },
  };
}

function ping(x: number, y: number): MapPingEvent {
  return {
    id: "p1",
    authorName: "Mestre",
    color: "#f59e0b",
    pointFeet: { xFeet: x, yFeet: y },
    createdAt: 1,
  };
}

const ALL_EVENTS: OutgoingEvent[] = [
  { type: "token:drag", sceneId: "s1", tokenId: "tok-visivel", position: { xFeet: 0, yFeet: 0 } },
  { type: "token:drag", sceneId: "s1", tokenId: "tok-oculto", position: { xFeet: 0, yFeet: 0 } },
  { type: "ruler:move", sceneId: "s1", ruler: ruler([0, 0], [5, 5]) },
  { type: "ruler:move", sceneId: "s1", ruler: ruler([25, 25], [50, 50]) },
  { type: "ruler:move", sceneId: "s1", ruler: null },
  { type: "map:ping", sceneId: "s1", ping: ping(0, 0) },
  { type: "map:ping", sceneId: "s1", ping: ping(22, 28) },
  { type: "log:changed", logId: "l1", visibility: "public" },
  { type: "log:changed", logId: "l2", visibility: "gm_only" },
  { type: "log:changed", logId: "l3", visibility: "blind" },
  { type: "character:changed", characterId: "c1" },
  { type: "scene:changed", sceneId: "s1" },
  { type: "scene:activated", sceneId: "s1" },
  { type: "scene:deleted", sceneId: "s1" },
  { type: "encounter:changed" },
  { type: "handout:share", handout: null },
  { type: "members:changed" },
  { type: "room:request_sync" },
];

function channelOf(event: OutgoingEvent, sender: WireSender): ChannelKind | null {
  return buildWireMessage(event, sender)?.channel ?? null;
}

describe("topicsFor / isGmOnlyChannel", () => {
  it("monta os quatro tópicos da campanha", () => {
    expect(topicsFor("abc")).toEqual({
      room: "vtt-room:abc",
      gmOut: "vtt-gm-out:abc",
      gmIn: "vtt-gm-in:abc",
      gm: "vtt-gm:abc",
    });
  });

  it("só vtt-gm-in e vtt-gm são lidos apenas pelo Mestre", () => {
    expect(isGmOnlyChannel("room")).toBe(false);
    expect(isGmOnlyChannel("gmOut")).toBe(false);
    expect(isGmOnlyChannel("gmIn")).toBe(true);
    expect(isGmOnlyChannel("gm")).toBe(true);
  });
});

describe("buildWireMessage: canal por evento e papel", () => {
  it.each<[OutgoingEvent, ChannelKind | null, ChannelKind | null]>([
    // evento, canal do Mestre, canal do jogador
    [{ type: "token:drag", sceneId: "s1", tokenId: "tok-visivel", position: { xFeet: 0, yFeet: 0 } }, "room", "room"],
    [{ type: "ruler:move", sceneId: "s1", ruler: ruler([0, 0], [5, 5]) }, "room", "room"],
    [{ type: "map:ping", sceneId: "s1", ping: ping(0, 0) }, "room", "room"],
    [{ type: "log:changed", logId: "l1", visibility: "public" }, "room", "room"],
    [{ type: "log:changed", logId: "l2", visibility: "gm_only" }, "gm", "gmIn"],
    [{ type: "log:changed", logId: "l3", visibility: "blind" }, "gm", "gmIn"],
    [{ type: "character:changed", characterId: "c1" }, "room", "room"],
    [{ type: "scene:changed", sceneId: "s1" }, "gmOut", "room"],
    [{ type: "scene:activated", sceneId: "s1" }, "gmOut", null],
    [{ type: "scene:deleted", sceneId: "s1" }, "gmOut", null],
    [{ type: "encounter:changed" }, "gmOut", "room"],
    [{ type: "handout:share", handout: null }, "gmOut", null],
    [{ type: "members:changed" }, "room", "room"],
    [{ type: "room:request_sync" }, "room", "room"],
  ])("%j → gm: %s, jogador: %s", (event, gmChannel, playerChannel) => {
    expect(channelOf(event, GM)).toBe(gmChannel);
    expect(channelOf(event, PLAYER)).toBe(playerChannel);
  });

  it("o arraste de token oculto do Mestre só vai para o vtt-gm", () => {
    expect(
      channelOf(
        { type: "token:drag", sceneId: "s1", tokenId: "tok-oculto", position: { xFeet: 0, yFeet: 0 } },
        GM,
      ),
    ).toBe("gm");
  });

  it.each<[string, OutgoingEvent]>([
    ["régua que começa no token oculto", { type: "ruler:move", sceneId: "s1", ruler: ruler([25, 25], [60, 60]) }],
    ["régua que termina no token oculto", { type: "ruler:move", sceneId: "s1", ruler: ruler([0, 0], [20, 30]) }],
    ["ping dentro da área do token oculto", { type: "map:ping", sceneId: "s1", ping: ping(29, 21) }],
    ["ping na borda do token oculto", { type: "map:ping", sceneId: "s1", ping: ping(30, 30) }],
  ])("%s só vai para o vtt-gm", (_label, event) => {
    expect(channelOf(event, GM)).toBe("gm");
  });

  it("régua e ping fora dos tokens ocultos vão para o vtt-room; limpar a régua também", () => {
    expect(channelOf({ type: "ruler:move", sceneId: "s1", ruler: ruler([0, 0], [19, 19]) }, GM)).toBe("room");
    expect(channelOf({ type: "map:ping", sceneId: "s1", ping: ping(31, 25) }, GM)).toBe("room");
    expect(channelOf({ type: "ruler:move", sceneId: "s1", ruler: null }, GM)).toBe("room");
  });

  it("o jogador nunca publica em vtt-gm-out nem em vtt-gm", () => {
    const sneaky: WireSender = { ...PLAYER, hiddenTokens: HIDDEN };
    for (const event of ALL_EVENTS) {
      const channel = channelOf(event, sneaky);
      expect(channel === "gmOut" || channel === "gm").toBe(false);
    }
  });

  it("nenhum payload carrega cena, encontro, log ou ficha", () => {
    const allowedKeys = new Set([
      "type",
      "senderId",
      "sceneId",
      "logId",
      "characterId",
      "tokenId",
      "position",
      "ruler",
      "ping",
      "handout",
    ]);
    for (const sender of [GM, PLAYER]) {
      for (const event of ALL_EVENTS) {
        const built = buildWireMessage(event, sender);
        if (!built) {
          continue;
        }
        for (const key of Object.keys(built.message)) {
          expect(allowedKeys.has(key), `${event.type}.${key}`).toBe(true);
        }
        expect(built.message.senderId).toBe(sender.memberId);
        // A visibilidade decide o canal, mas não viaja.
        expect("visibility" in built.message).toBe(false);
      }
    }
  });
});

describe("isAcceptedOnChannel / parseWireEvent", () => {
  it("cada canal só aceita os eventos que o roteamento publica nele", () => {
    expect(isAcceptedOnChannel("room", "handout:share")).toBe(false);
    expect(isAcceptedOnChannel("room", "scene:activated")).toBe(false);
    expect(isAcceptedOnChannel("room", "scene:deleted")).toBe(false);
    expect(isAcceptedOnChannel("gmOut", "handout:share")).toBe(true);
    expect(isAcceptedOnChannel("gmIn", "log:changed")).toBe(true);
    expect(isAcceptedOnChannel("gmIn", "scene:changed")).toBe(false);
    expect(isAcceptedOnChannel("gm", "token:drag")).toBe(true);
    for (const sender of [GM, PLAYER]) {
      for (const event of ALL_EVENTS) {
        const built = buildWireMessage(event, sender);
        if (built) {
          expect(isAcceptedOnChannel(built.channel, built.message.type)).toBe(true);
        }
      }
    }
  });

  it("aceita só notificações bem formadas", () => {
    expect(parseWireEvent({ type: "log:changed", senderId: "a", logId: "l1" })).toEqual({
      type: "log:changed",
      senderId: "a",
      logId: "l1",
    });
    expect(parseWireEvent({ type: "log:changed", senderId: "a" })).toBeNull();
    expect(parseWireEvent({ type: "scene:update", senderId: "a", scene: {} })).toBeNull();
    expect(parseWireEvent("lixo")).toBeNull();
    expect(parseWireEvent(null)).toBeNull();
    expect(
      parseWireEvent({ type: "token:drag", senderId: "a", sceneId: "s", tokenId: "t", position: { xFeet: 1, yFeet: 2 } }),
    ).not.toBeNull();
    expect(
      parseWireEvent({ type: "token:drag", senderId: "a", sceneId: "s", tokenId: "t", position: "x" }),
    ).toBeNull();
  });
});
