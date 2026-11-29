import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomParticipant, SceneToken } from "@/types";
import type { RoomTransportHandlers } from "./roomTransport";

/**
 * Transporte no modo Supabase com um cliente falso: quais canais cada papel
 * assina, por onde cada envio sai e o que é descartado ao receber.
 */

interface FakeChannel {
  topic: string;
  config: { private?: boolean; presence?: { key: string } };
  subscribed: boolean;
  state: string;
  broadcastHandler: ((msg: { payload: unknown }) => void) | null;
  sent: unknown[];
  httpSent: unknown[];
}

const fake = vi.hoisted(() => ({ channels: [] as FakeChannel[] }));

function makeClient() {
  return {
    channel(topic: string, opts: { config: FakeChannel["config"] }) {
      const ch: FakeChannel = {
        topic,
        config: opts.config,
        subscribed: false,
        state: "closed",
        broadcastHandler: null,
        sent: [],
        httpSent: [],
      };
      fake.channels.push(ch);
      const api = {
        on(type: string, _filter: unknown, cb: (msg: { payload: unknown }) => void) {
          if (type === "broadcast") {
            ch.broadcastHandler = cb;
          }
          return api;
        },
        subscribe(cb: (status: string) => void) {
          ch.subscribed = true;
          ch.state = "joined";
          cb("SUBSCRIBED");
          return api;
        },
        get state() {
          return ch.state;
        },
        send(msg: { payload: unknown }) {
          ch.sent.push(msg.payload);
          return Promise.resolve("ok");
        },
        httpSend(_event: string, payload: unknown) {
          ch.httpSent.push(payload);
          return Promise.resolve({ success: true });
        },
        track: () => Promise.resolve("ok"),
        untrack: () => Promise.resolve("ok"),
        presenceState: () => ({}),
      };
      return api;
    },
    removeChannel: () => Promise.resolve("ok"),
  };
}

vi.mock("@/lib/supabase", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/supabase")>();
  const client = makeClient();
  return {
    ...original,
    getRuntimeMode: () => "supabase" as const,
    getSupabaseBrowserClient: () => client,
  };
});

const { connectRoomTransport } = await import("./roomTransport");

function self(role: "gm" | "player"): RoomParticipant {
  return {
    memberId: role === "gm" ? "m-gm" : "m-lyra",
    displayName: role,
    role,
    color: "#10b981",
    lastSeenAt: 0,
  };
}

function handlers(): RoomTransportHandlers & Record<string, ReturnType<typeof vi.fn>> {
  return {
    onParticipantsChange: vi.fn(),
    onLogAppend: vi.fn(),
    onLogUpdate: vi.fn(),
    onCampaignUpdate: vi.fn(),
    onConnectionStateChange: vi.fn(),
    onLogChanged: vi.fn(),
    onSceneChanged: vi.fn(),
    onSceneActivate: vi.fn(),
    onHandoutShare: vi.fn(),
    onTokenDrag: vi.fn(),
  };
}

const byTopic = (topic: string) => fake.channels.find((c) => c.topic === topic);

const HIDDEN: SceneToken[] = [
  {
    id: "tok-oculto",
    name: "Assassino",
    position: { xFeet: 20, yFeet: 20 },
    sizeFeet: 5,
    hpCurrent: 1,
    hpMax: 1,
    hpTemp: 0,
    exhaustion: 0,
    heroicInspiration: false,
    disposition: "hostile",
    color: "#ef4444",
    hiddenFromPlayers: true,
  },
];

beforeEach(() => {
  fake.channels.length = 0;
});

describe("connectRoomTransport (Supabase)", () => {
  it("o jogador assina só vtt-room e vtt-gm-out; o Mestre, os quatro; todos privados", () => {
    connectRoomTransport("c1", self("player"), handlers());
    expect(fake.channels.filter((c) => c.subscribed).map((c) => c.topic)).toEqual([
      "vtt-room:c1",
      "vtt-gm-out:c1",
    ]);
    fake.channels.length = 0;
    connectRoomTransport("c1", self("gm"), handlers());
    expect(fake.channels.filter((c) => c.subscribed).map((c) => c.topic)).toEqual([
      "vtt-room:c1",
      "vtt-gm-out:c1",
      "vtt-gm-in:c1",
      "vtt-gm:c1",
    ]);
    expect(fake.channels.every((c) => c.config.private === true)).toBe(true);
  });

  it("rolagem blind do jogador sai por REST no vtt-gm-in, só com o id", () => {
    const t = connectRoomTransport("c1", self("player"), handlers());
    t.broadcastLogAppend({
      id: "l1",
      campaignId: "c1",
      authorId: "m-lyra",
      authorName: "Lyra",
      authorRole: "player",
      authorColor: "#10b981",
      visibility: "blind",
      kind: "roll",
      payload: { text: "Furtividade", rollResult: undefined },
      createdAt: "2026-11-29T00:00:00.000Z",
    });
    const gmIn = byTopic("vtt-gm-in:c1")!;
    expect(gmIn.subscribed).toBe(false);
    expect(gmIn.httpSent).toEqual([{ type: "log:changed", senderId: "m-lyra", logId: "l1" }]);
    expect(byTopic("vtt-room:c1")!.sent).toEqual([{ type: "room:request_sync", senderId: "m-lyra" }]);
  });

  it("a cena do Mestre vai como notificação pelo vtt-gm-out", () => {
    const t = connectRoomTransport("c1", self("gm"), handlers());
    t.broadcastSceneUpdate({
      id: "s1",
      campaignId: "c1",
      name: "Cripta",
      mapImageUrl: null,
      gridSizePx: 52,
      gridOffsetX: 0,
      gridOffsetY: 0,
      fogState: { enabled: false, revealedCells: [] },
      tokensState: { tokens: HIDDEN, templates: [] },
    });
    expect(byTopic("vtt-gm-out:c1")!.sent).toEqual([
      { type: "scene:changed", senderId: "m-gm", sceneId: "s1" },
    ]);
  });

  it("o arraste de token oculto do Mestre vai pelo vtt-gm", async () => {
    vi.useFakeTimers();
    const t = connectRoomTransport("c1", self("gm"), handlers(), {
      getHiddenTokens: () => HIDDEN,
    });
    t.broadcastTokenDragThrottled("s1", "tok-oculto", { xFeet: 25, yFeet: 25 });
    await vi.advanceTimersByTimeAsync(100);
    vi.useRealTimers();
    expect(byTopic("vtt-gm:c1")!.sent).toHaveLength(1);
    expect(
      byTopic("vtt-room:c1")!.sent.filter(
        (m) => (m as { type: string }).type === "token:drag",
      ),
    ).toEqual([]);
  });

  it("recebe só notificações: descarta payload de dados e eventos fora do canal", () => {
    const h = handlers();
    connectRoomTransport("c1", self("player"), h);
    const room = byTopic("vtt-room:c1")!;
    const gmOut = byTopic("vtt-gm-out:c1")!;

    // Formato antigo com a cena inteira: ignorado.
    room.broadcastHandler!({ payload: { type: "scene:update", senderId: "x", scene: {} } });
    // Notificação com campos extras: só o id chega ao handler.
    room.broadcastHandler!({
      payload: { type: "scene:changed", senderId: "x", sceneId: "s1", scene: { tokens: ["vaza"] } },
    });
    // Handout e troca de cena forjados por um jogador no vtt-room: ignorados.
    room.broadcastHandler!({ payload: { type: "handout:share", senderId: "x", handout: null } });
    room.broadcastHandler!({ payload: { type: "scene:activated", senderId: "x", sceneId: "s2" } });
    // Os mesmos eventos pelo vtt-gm-out (só o Mestre publica lá): aceitos.
    gmOut.broadcastHandler!({ payload: { type: "scene:activated", senderId: "m-gm", sceneId: "s2" } });
    gmOut.broadcastHandler!({ payload: { type: "handout:share", senderId: "m-gm", handout: null } });

    expect(h.onSceneChanged).toHaveBeenCalledTimes(1);
    expect(h.onSceneChanged).toHaveBeenCalledWith("s1");
    expect(h.onSceneActivate).toHaveBeenCalledTimes(1);
    expect(h.onSceneActivate).toHaveBeenCalledWith("s2");
    expect(h.onHandoutShare).toHaveBeenCalledTimes(1);
    expect(h.onLogAppend).not.toHaveBeenCalled();
  });
});
