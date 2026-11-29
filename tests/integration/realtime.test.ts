import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { topicsFor } from "@/lib/realtime/channelRouting";
import type { SceneToken, TokensStateData } from "@/types";
import { expectOk, newAnonymousUser } from "./supabaseLocal";

/**
 * Canais privados do Realtime contra o Supabase local (só privado, ver
 * `globalSetup.ts`). Atores: gm, player, rival (outro jogador) e outsider
 * (usuário anônimo sem vínculo com a campanha).
 */

interface Membership {
  campaign: { id: string; invite_code: string };
  member: { id: string };
}

interface WirePayload {
  type: string;
  senderId: string;
  [key: string]: unknown;
}

const EVENT = "room_event";
/** Janela para concluir que uma mensagem NÃO chegou. */
const SILENCE_MS = 1500;

let gm: SupabaseClient;
let player: SupabaseClient;
let rival: SupabaseClient;
let outsider: SupabaseClient;
let campaignId: string;
let playerMemberId: string;
const opened: Array<{ client: SupabaseClient; channel: RealtimeChannel }> = [];

const SCENE_ID = crypto.randomUUID();

async function authRealtime(client: SupabaseClient): Promise<void> {
  const { data } = await client.auth.getSession();
  await client.realtime.setAuth(data.session?.access_token ?? null);
}

function token(id: string, extra: Partial<SceneToken> = {}): SceneToken {
  return {
    id,
    name: id,
    position: { xFeet: 10, yFeet: 10 },
    sizeFeet: 5,
    hpCurrent: 12,
    hpMax: 12,
    hpTemp: 0,
    exhaustion: 0,
    heroicInspiration: false,
    disposition: "hostile",
    color: "#ef4444",
    ...extra,
  };
}

interface Listener {
  channel: RealtimeChannel;
  received: WirePayload[];
  status: string;
  error: string | null;
}

/** Assina o tópico e devolve o status final (SUBSCRIBED, CHANNEL_ERROR...). */
function listen(
  client: SupabaseClient,
  topic: string,
  options: { isPrivate?: boolean } = {},
): Promise<Listener> {
  const channel = client.channel(topic, {
    config: {
      private: options.isPrivate ?? true,
      broadcast: { self: false },
    },
  });
  opened.push({ client, channel });
  const listener: Listener = { channel, received: [], status: "", error: null };
  channel.on("broadcast", { event: EVENT }, ({ payload }) => {
    listener.received.push(payload as WirePayload);
  });
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      listener.status = "TIMED_OUT";
      resolve(listener);
    }, 8000);
    channel.subscribe((status, err) => {
      if (status === "SUBSCRIBED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        if (listener.status) {
          return;
        }
        clearTimeout(timer);
        listener.status = status;
        listener.error = err?.message ?? null;
        resolve(listener);
      }
    });
  });
}

/** Envio REST (sem assinar), como o jogador faz no `vtt-gm-in`. */
async function restSend(
  client: SupabaseClient,
  topic: string,
  payload: WirePayload,
): Promise<boolean> {
  const channel = client.channel(topic, { config: { private: true } });
  try {
    await channel.httpSend(EVENT, payload);
    return true;
  } catch {
    return false;
  } finally {
    void client.removeChannel(channel);
  }
}

async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Tempo esgotado esperando a mensagem.");
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}

const silence = () => new Promise((r) => setTimeout(r, SILENCE_MS));

beforeAll(async () => {
  ({ client: gm } = await newAnonymousUser());
  ({ client: player } = await newAnonymousUser());
  ({ client: rival } = await newAnonymousUser());
  ({ client: outsider } = await newAnonymousUser());

  const created = expectOk(
    await gm.rpc("create_campaign", {
      p_name: "Mesa do Realtime",
      p_default_unit: "ft",
      p_display_name: "Mestre",
      p_color: "#f59e0b",
    }),
  ) as Membership;
  campaignId = created.campaign.id;

  const join = async (client: SupabaseClient, name: string) =>
    (
      expectOk(
        await client.rpc("join_campaign", {
          p_invite_code: created.campaign.invite_code,
          p_display_name: name,
          p_color: "#10b981",
        }),
      ) as Membership
    ).member.id;
  playerMemberId = await join(player, "Lyra");
  await join(rival, "Thorin");

  await Promise.all([gm, player, rival, outsider].map(authRealtime));
});

// Um tópico por cliente de cada vez: assinar o mesmo tópico de novo no mesmo
// cliente, com o anterior ainda aberto, dá TIMED_OUT.
afterEach(async () => {
  const toClose = opened.splice(0);
  await Promise.all(
    toClose.map(({ client, channel }) => client.removeChannel(channel)),
  );
});

describe("quem assina cada canal", () => {
  it("o jogador não assina o vtt-gm", async () => {
    const l = await listen(player, topicsFor(campaignId).gm);
    expect(l.status).toBe("CHANNEL_ERROR");
  });

  it("um usuário de fora não assina nenhum dos quatro canais", async () => {
    const t = topicsFor(campaignId);
    // Em sequência: cada recusa fecha o canal antes da próxima tentativa.
    const results: Listener[] = [];
    for (const topic of [t.room, t.gmOut, t.gmIn, t.gm]) {
      const l = await listen(outsider, topic);
      results.push(l);
      await outsider.removeChannel(l.channel);
    }
    expect(results.map((r) => r.status)).toEqual([
      "CHANNEL_ERROR",
      "CHANNEL_ERROR",
      "CHANNEL_ERROR",
      "CHANNEL_ERROR",
    ]);
    // Cada recusa no mesmo socket chega ~5 s depois da anterior.
  }, 45_000);

  it("membros assinam vtt-room e vtt-gm-out; o Mestre assina os quatro", async () => {
    const t = topicsFor(campaignId);
    const playerSide = await Promise.all(
      [t.room, t.gmOut].map((topic) => listen(player, topic)),
    );
    const gmSide = await Promise.all(
      [t.room, t.gmOut, t.gmIn, t.gm].map((topic) => listen(gm, topic)),
    );
    expect([...playerSide, ...gmSide].every((l) => l.status === "SUBSCRIBED")).toBe(true);
  });

  it("um canal público (sem private: true) é recusado no stack local", async () => {
    const l = await listen(gm, topicsFor(campaignId).room, { isPrivate: false });
    expect(l.status).toBe("CHANNEL_ERROR");
  });
});

describe("quem recebe cada mensagem", () => {
  // O Realtime (v2.177) exige permissão de LEITURA para assinar: o jogador nem
  // assina o vtt-gm-in. Ele só publica lá pelo envio REST, sem assinar.
  it("o jogador não assina o vtt-gm-in, mas publica nele por REST; só o Mestre recebe", async () => {
    const t = topicsFor(campaignId);
    const playerIn = await listen(player, t.gmIn);
    expect(playerIn.status).toBe("CHANNEL_ERROR");
    await player.removeChannel(playerIn.channel);

    const gmIn = await listen(gm, t.gmIn);
    const playerRoom = await listen(player, t.room);
    const playerOut = await listen(player, t.gmOut);
    expect(
      [gmIn, playerRoom, playerOut].every((l) => l.status === "SUBSCRIBED"),
    ).toBe(true);

    const marker = crypto.randomUUID();
    expect(
      await restSend(rival, t.gmIn, {
        type: "log:changed",
        senderId: "rival",
        logId: marker,
      }),
    ).toBe(true);

    await waitFor(() => gmIn.received.some((m) => m.logId === marker));
    await silence();
    expect(playerRoom.received).toEqual([]);
    expect(playerOut.received).toEqual([]);
  });

  it("a mensagem que o jogador envia no vtt-gm-out não chega a ninguém", async () => {
    const t = topicsFor(campaignId);
    const gmOut = await listen(gm, t.gmOut);
    const rivalOut = await listen(rival, t.gmOut);
    const playerOut = await listen(player, t.gmOut);
    expect([gmOut, rivalOut, playerOut].every((l) => l.status === "SUBSCRIBED")).toBe(true);

    const forged = { type: "handout:share", senderId: "player", handout: null };
    await playerOut.channel.send({ type: "broadcast", event: EVENT, payload: forged });
    await restSend(player, t.gmOut, forged);

    await silence();
    expect(gmOut.received).toEqual([]);
    expect(rivalOut.received).toEqual([]);
  });

  it("o Mestre salva cena com token oculto e notifica no vtt-gm-out; o jogador relê sem o token oculto nem o template preso a ele", async () => {
    const t = topicsFor(campaignId);
    const playerOut = await listen(player, t.gmOut);
    const gmOut = await listen(gm, t.gmOut);
    expect(playerOut.status).toBe("SUBSCRIBED");
    expect(gmOut.status).toBe("SUBSCRIBED");

    const tokensState: TokensStateData = {
      tokens: [
        token("tok-visivel", { disposition: "ally" }),
        token("tok-oculto", { hiddenFromPlayers: true }),
      ],
      templates: [
        {
          id: "tpl-oculto",
          kind: "Sphere",
          color: "#ef4444",
          originFeet: { xFeet: 10, yFeet: 10 },
          sizeFeet: 10,
          rotationDeg: 0,
          attachedTokenId: "tok-oculto",
        },
      ],
    };
    expectOk(
      await gm.rpc("gm_save_scene", {
        p_scene: {
          id: SCENE_ID,
          campaignId,
          name: "Cripta",
          mapImageUrl: null,
          gridSizePx: 52,
          gridOffsetX: 0,
          gridOffsetY: 0,
          fogState: { enabled: false, revealedCells: [] },
          tokensState,
        },
      }),
    );
    expectOk(
      await gm
        .from("campaigns")
        .update({ active_scene_id: SCENE_ID })
        .eq("id", campaignId)
        .select("id"),
    );

    await gmOut.channel.send({
      type: "broadcast",
      event: EVENT,
      payload: { type: "scene:changed", senderId: "gm", sceneId: SCENE_ID },
    });
    await waitFor(() =>
      playerOut.received.some((m) => m.type === "scene:changed"),
    );
    const notice = playerOut.received.find((m) => m.type === "scene:changed")!;
    expect(Object.keys(notice).sort()).toEqual(["sceneId", "senderId", "type"]);

    const rows = expectOk(
      await player
        .from("scenes")
        .select("tokens_state")
        .eq("id", notice.sceneId as string),
    ) as Array<{ tokens_state: TokensStateData }>;
    const seen = rows[0]!.tokens_state;
    expect(seen.tokens.map((tk) => tk.id)).toEqual(["tok-visivel"]);
    expect((seen.templates ?? []).map((tp) => tp.id)).toEqual([]);
  });

  it("rolagem blind de jogador: chega ao Mestre, que relê o resultado completo, e não chega ao outro jogador", async () => {
    const t = topicsFor(campaignId);
    const gmIn = await listen(gm, t.gmIn);
    const rivalRoom = await listen(rival, t.room);
    const rivalOut = await listen(rival, t.gmOut);
    expect(
      [gmIn, rivalRoom, rivalOut].every((l) => l.status === "SUBSCRIBED"),
    ).toBe(true);

    const logId = crypto.randomUUID();
    // Sem `.select()`: o jogador não lê a própria rolagem blind (só o Mestre).
    const inserted = await player
        .from("roll_logs")
        .insert({
          id: logId,
          campaign_id: campaignId,
          author_member_id: playerMemberId,
          author_name: "Lyra",
          author_role: "player",
          visibility: "blind",
          kind: "roll",
          payload: {
            text: "Furtividade",
            rollResult: { total: 17 },
            authorId: playerMemberId,
            authorColor: "#10b981",
          },
        });
    expect(inserted.error).toBeNull();
    expect(
      await restSend(player, t.gmIn, {
        type: "log:changed",
        senderId: playerMemberId,
        logId,
      }),
    ).toBe(true);

    await waitFor(() => gmIn.received.some((m) => m.logId === logId));
    const gmView = expectOk(
      await gm.rpc("fetch_room_log", { p_log_id: logId }),
    ) as Array<{ payload: { rollResult?: { total: number }; masked?: boolean } }>;
    expect(gmView[0]?.payload.rollResult?.total).toBe(17);

    await silence();
    for (const l of [rivalRoom, rivalOut]) {
      expect(l.received.some((m) => m.logId === logId)).toBe(false);
    }
    const rivalView = expectOk(
      await rival.rpc("fetch_room_log", { p_log_id: logId }),
    ) as Array<{ payload: { rollResult?: unknown; masked?: boolean } }>;
    expect(rivalView[0]?.payload.masked).toBe(true);
    expect(rivalView[0]?.payload.rollResult).toBeUndefined();
  });

  it("fetch_room_log: gm_only de jogador só aparece para o autor e o Mestre", async () => {
    const logId = crypto.randomUUID();
    const res = await player.from("roll_logs").insert({
      id: logId,
      campaign_id: campaignId,
      author_member_id: playerMemberId,
      author_name: "Lyra",
      author_role: "player",
      visibility: "gm_only",
      kind: "chat",
      payload: { text: "segredo", authorId: playerMemberId },
    });
    expect(res.error).toBeNull();
    const forAuthor = expectOk(
      await player.rpc("fetch_room_log", { p_log_id: logId }),
    ) as unknown[];
    const forGm = expectOk(
      await gm.rpc("fetch_room_log", { p_log_id: logId }),
    ) as unknown[];
    const forRival = expectOk(
      await rival.rpc("fetch_room_log", { p_log_id: logId }),
    ) as unknown[];
    const forOutsider = expectOk(
      await outsider.rpc("fetch_room_log", { p_log_id: logId }),
    ) as unknown[];
    expect([forAuthor.length, forGm.length, forRival.length, forOutsider.length]).toEqual([1, 1, 0, 0]);
  });
});
