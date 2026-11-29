import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { topicsFor } from "@/lib/realtime/channelRouting";
import type { SceneToken, TokensStateData } from "@/types";
import { expectError, expectOk, newAnonymousUser } from "./supabaseLocal";

/**
 * Membros (migração 000500): remove_member, leave_campaign e
 * regenerate_invite_code. Atores: gm (único Mestre), player (vai ser
 * removido), rival (sai por conta própria) e newcomer (testa o convite).
 */

interface Membership {
  campaign: { id: string; invite_code: string };
  member: { id: string };
}

let gm: SupabaseClient;
let player: SupabaseClient;
let rival: SupabaseClient;
let newcomer: SupabaseClient;
let campaignId: string;
let inviteCode: string;
let gmMemberId: string;
let playerMemberId: string;
let rivalMemberId: string;

const PLAYER_CHAR_ID = crypto.randomUUID();
const SCENE_ID = crypto.randomUUID();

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
    disposition: "ally",
    color: "#10b981",
    ...extra,
  };
}

async function authRealtime(client: SupabaseClient): Promise<void> {
  const { data } = await client.auth.getSession();
  await client.realtime.setAuth(data.session?.access_token ?? null);
}

/** Assina o tópico privado e devolve o primeiro status final. */
function subscribeStatus(client: SupabaseClient, topic: string): Promise<string> {
  const channel = client.channel(topic, { config: { private: true } });
  return new Promise((resolve) => {
    let done = false;
    const finish = (status: string) => {
      if (done) {
        return;
      }
      done = true;
      void client.removeChannel(channel);
      resolve(status);
    };
    const timer = setTimeout(() => finish("TIMED_OUT"), 10_000);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED" || status === "CHANNEL_ERROR") {
        clearTimeout(timer);
        finish(status);
      }
    });
  });
}

beforeAll(async () => {
  ({ client: gm } = await newAnonymousUser());
  ({ client: player } = await newAnonymousUser());
  ({ client: rival } = await newAnonymousUser());
  ({ client: newcomer } = await newAnonymousUser());

  const created = expectOk(
    await gm.rpc("create_campaign", {
      p_name: "Mesa dos Membros",
      p_default_unit: "ft",
      p_display_name: "Mestre",
      p_color: "#f59e0b",
    }),
  ) as Membership;
  campaignId = created.campaign.id;
  inviteCode = created.campaign.invite_code;
  gmMemberId = created.member.id;

  const join = async (client: SupabaseClient, name: string) =>
    (
      expectOk(
        await client.rpc("join_campaign", {
          p_invite_code: inviteCode,
          p_display_name: name,
          p_color: "#10b981",
        }),
      ) as Membership
    ).member.id;
  playerMemberId = await join(player, "Lyra");
  rivalMemberId = await join(rival, "Thorin");

  // Ficha do jogador, com token visível e outro na camada oculta do Mestre
  expectOk(
    await player.from("characters").insert({
      id: PLAYER_CHAR_ID,
      campaign_id: campaignId,
      owner_member_id: playerMemberId,
      name: "Lyra",
      sheet_data: { name: "Lyra" },
    }),
  );
  const tokensState: TokensStateData = {
    tokens: [
      token("tok-lyra", { characterId: PLAYER_CHAR_ID, ownerMemberId: playerMemberId }),
      token("tok-lyra-oculto", {
        characterId: PLAYER_CHAR_ID,
        ownerMemberId: playerMemberId,
        hiddenFromPlayers: true,
      }),
    ],
    templates: [],
  };
  expectOk(
    await gm.rpc("gm_save_scene", {
      p_scene: {
        id: SCENE_ID,
        campaignId,
        name: "Taverna",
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
  expectOk(
    await player.from("roll_logs").insert({
      id: crypto.randomUUID(),
      campaign_id: campaignId,
      author_member_id: playerMemberId,
      author_name: "Lyra",
      author_role: "player",
      visibility: "public",
      kind: "chat",
      payload: { text: "olá", authorId: playerMemberId },
    }),
  );

  await Promise.all([gm, player, rival, newcomer].map(authRealtime));
});

describe("remove_member", () => {
  it("jogador não remove ninguém", async () => {
    const err = expectError(
      await player.rpc("remove_member", { p_member_id: rivalMemberId }),
    );
    expect(err.message).toContain("forbidden");
    const err2 = expectError(
      await player.rpc("remove_member", { p_member_id: gmMemberId }),
    );
    expect(err2.message).toContain("forbidden");
  });

  it("o último Mestre não pode ser removido", async () => {
    const err = expectError(
      await gm.rpc("remove_member", { p_member_id: gmMemberId }),
    );
    expect(err.message).toContain("last_gm");
  });

  it("antes de sair, o jogador assina o vtt-room", async () => {
    expect(await subscribeStatus(player, topicsFor(campaignId).room)).toBe(
      "SUBSCRIBED",
    );
  });

  it("o Mestre remove o jogador; as fichas dele ficam sem dono e os tokens acompanham", async () => {
    expectOk(await gm.rpc("remove_member", { p_member_id: playerMemberId }));

    const chars = expectOk(
      await gm.from("characters").select("owner_member_id").eq("id", PLAYER_CHAR_ID),
    ) as Array<{ owner_member_id: string | null }>;
    expect(chars[0]?.owner_member_id).toBeNull();

    const scenes = expectOk(
      await gm.from("scenes").select("tokens_state").eq("id", SCENE_ID),
    ) as Array<{ tokens_state: TokensStateData }>;
    const visible = scenes[0]!.tokens_state.tokens.find((t) => t.id === "tok-lyra");
    expect(visible?.ownerMemberId ?? null).toBeNull();

    const layers = expectOk(
      await gm.from("scene_gm_layers").select("hidden_tokens").eq("scene_id", SCENE_ID),
    ) as Array<{ hidden_tokens: SceneToken[] }>;
    const hidden = layers[0]!.hidden_tokens.find((t) => t.id === "tok-lyra-oculto");
    expect(hidden?.ownerMemberId ?? null).toBeNull();

    const members = expectOk(
      await gm.from("campaign_members").select("id").eq("campaign_id", campaignId),
    ) as Array<{ id: string }>;
    expect(members.map((m) => m.id)).not.toContain(playerMemberId);
  });

  it("o removido perde o acesso às tabelas da campanha", async () => {
    for (const table of ["campaigns", "characters", "scenes", "roll_logs", "campaign_members"] as const) {
      const column = table === "campaigns" ? "id" : "campaign_id";
      const rows = expectOk(
        await player.from(table).select("*").eq(column, campaignId),
      ) as unknown[];
      expect(rows, table).toEqual([]);
    }
    const logs = expectOk(
      await player.rpc("fetch_room_logs", { p_campaign_id: campaignId, p_limit: 50 }),
    ) as unknown[];
    expect(logs).toEqual([]);
  });

  it("o removido não assina mais os canais do Realtime ao reconectar", async () => {
    const t = topicsFor(campaignId);
    expect(await subscribeStatus(player, t.room)).toBe("CHANNEL_ERROR");
    expect(await subscribeStatus(player, t.gmOut)).toBe("CHANNEL_ERROR");
  }, 30_000);
});

describe("leave_campaign", () => {
  it("o último Mestre não pode sair", async () => {
    const err = expectError(
      await gm.rpc("leave_campaign", { p_campaign_id: campaignId }),
    );
    expect(err.message).toContain("last_gm");
  });

  it("o jogador sai por conta própria e perde o vínculo", async () => {
    expectOk(await rival.rpc("leave_campaign", { p_campaign_id: campaignId }));
    const mine = expectOk(
      await rival.rpc("get_my_membership", { p_campaign_id: campaignId }),
    );
    expect(mine).toBeNull();
    const members = expectOk(
      await gm.from("campaign_members").select("id").eq("campaign_id", campaignId),
    ) as Array<{ id: string }>;
    expect(members.map((m) => m.id)).toEqual([gmMemberId]);
  });

  it("quem não é membro não sai de nada", async () => {
    const err = expectError(
      await newcomer.rpc("leave_campaign", { p_campaign_id: campaignId }),
    );
    expect(err.message).toContain("not_member");
  });
});

describe("regenerate_invite_code", () => {
  it("jogador não consegue regenerar", async () => {
    const member = expectOk(
      await newcomer.rpc("join_campaign", {
        p_invite_code: inviteCode,
        p_display_name: "Novato",
        p_color: "#38bdf8",
      }),
    ) as Membership;
    expect(member.campaign.id).toBe(campaignId);
    const err = expectError(
      await newcomer.rpc("regenerate_invite_code", { p_campaign_id: campaignId }),
    );
    expect(err.message).toContain("forbidden");
  });

  it("o Mestre gera um código novo; o antigo falha no join_campaign", async () => {
    const fresh = expectOk(
      await gm.rpc("regenerate_invite_code", { p_campaign_id: campaignId }),
    ) as string;
    expect(fresh).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect(fresh).not.toBe(inviteCode);

    // O removido tenta voltar com o código antigo
    const err = expectError(
      await player.rpc("join_campaign", {
        p_invite_code: inviteCode,
        p_display_name: "Lyra",
        p_color: "#10b981",
      }),
    );
    expect(err.message).toContain("campaign_not_found");

    const back = expectOk(
      await player.rpc("join_campaign", {
        p_invite_code: fresh,
        p_display_name: "Lyra",
        p_color: "#10b981",
      }),
    ) as Membership;
    expect(back.campaign.id).toBe(campaignId);
  });
});
