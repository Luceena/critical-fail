import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { rollDice } from "@/engine/dice";
import type {
  CombatEncounterState,
  SceneToken,
  TokensStateData,
} from "@/types";
import { expectError, expectOk, newAnonymousUser } from "./supabaseLocal";

/**
 * Dono das fichas (RPC set_character_owner) contra o Supabase local.
 * Atores: gm, player (recebe a ficha) e rival (outro jogador da mesa).
 */

interface Membership {
  campaign: { id: string; invite_code: string };
  member: { id: string };
}

interface SceneOpResult {
  tokensState: TokensStateData;
  templateId: string | null;
}

let gm: SupabaseClient;
let player: SupabaseClient;
let rival: SupabaseClient;
let campaignId: string;
let playerMemberId: string;
let rivalMemberId: string;
let foreignMemberId: string;

const PREGEN_ID = crypto.randomUUID();
const RIVAL_CHAR_ID = crypto.randomUUID();
const SCENE_ID = crypto.randomUUID();
const HIDDEN_SCENE_ID = crypto.randomUUID();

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
    color: "#f59e0b",
    ...extra,
  };
}

function scene(id: string, tokens: SceneToken[]) {
  return {
    id,
    campaignId,
    name: id,
    mapImageUrl: null,
    gridSizePx: 52,
    gridOffsetX: 0,
    gridOffsetY: 0,
    fogState: { enabled: false, revealedCells: [] },
    tokensState: { tokens, templates: [] },
  };
}

async function tokenOwner(
  client: SupabaseClient,
  sceneId: string,
  tokenId: string,
): Promise<string | null | undefined> {
  const rows = expectOk(
    await client.from("scenes").select("tokens_state").eq("id", sceneId),
  ) as Array<{ tokens_state: TokensStateData }>;
  return rows[0]?.tokens_state.tokens.find((t) => t.id === tokenId)
    ?.ownerMemberId;
}

async function hiddenTokenOwner(): Promise<string | null | undefined> {
  const rows = expectOk(
    await gm
      .from("scene_gm_layers")
      .select("hidden_tokens")
      .eq("scene_id", HIDDEN_SCENE_ID),
  ) as Array<{ hidden_tokens: SceneToken[] }>;
  return rows[0]?.hidden_tokens.find((t) => t.id === "tok-pregen-hidden")
    ?.ownerMemberId;
}

async function pregenOwner(): Promise<string | null> {
  const rows = expectOk(
    await gm.from("characters").select("owner_member_id").eq("id", PREGEN_ID),
  ) as Array<{ owner_member_id: string | null }>;
  return rows[0]!.owner_member_id;
}

function setOwner(client: SupabaseClient, memberId: string | null) {
  return client.rpc("set_character_owner", {
    p_character_id: PREGEN_ID,
    p_member_id: memberId,
  });
}

function movePregen(client: SupabaseClient, xFeet: number) {
  return client.rpc("player_scene_op", {
    p_scene_id: SCENE_ID,
    p_op: { kind: "move_token", tokenId: "tok-pregen", xFeet, yFeet: 20 },
  });
}

beforeAll(async () => {
  ({ client: gm } = await newAnonymousUser());
  ({ client: player } = await newAnonymousUser());
  ({ client: rival } = await newAnonymousUser());

  const created = expectOk(
    await gm.rpc("create_campaign", {
      p_name: "Mesa das Fichas",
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
  rivalMemberId = await join(rival, "Thorin");

  // Membro de OUTRA campanha (não pode receber fichas desta)
  const { client: stranger } = await newAnonymousUser();
  foreignMemberId = (
    expectOk(
      await stranger.rpc("create_campaign", {
        p_name: "Outra Mesa",
        p_default_unit: "ft",
        p_display_name: "Outro",
        p_color: "#38bdf8",
      }),
    ) as Membership
  ).member.id;

  // Ficha pré-gerada pelo Mestre (sem dono) e ficha do rival
  expectOk(
    await gm.from("characters").insert({
      id: PREGEN_ID,
      campaign_id: campaignId,
      owner_member_id: null,
      name: "Guerreira Pré-gerada",
      sheet_data: { name: "Guerreira Pré-gerada", heroicInspiration: true },
    }),
  );
  expectOk(
    await rival.from("characters").insert({
      id: RIVAL_CHAR_ID,
      campaign_id: campaignId,
      owner_member_id: rivalMemberId,
      name: "Thorin",
      sheet_data: { name: "Thorin" },
    }),
  );

  expectOk(
    await gm.rpc("gm_save_scene", {
      p_scene: scene(SCENE_ID, [
        token("tok-pregen", { characterId: PREGEN_ID, ownerMemberId: null }),
        token("tok-rival", {
          characterId: RIVAL_CHAR_ID,
          ownerMemberId: rivalMemberId,
        }),
      ]),
    }),
  );
  expectOk(
    await gm.rpc("gm_save_scene", {
      p_scene: scene(HIDDEN_SCENE_ID, [
        token("tok-pregen-hidden", {
          characterId: PREGEN_ID,
          ownerMemberId: null,
          hiddenFromPlayers: true,
        }),
      ]),
    }),
  );
  expectOk(
    await gm
      .from("campaigns")
      .update({ active_scene_id: SCENE_ID })
      .eq("id", campaignId),
  );
});

describe("set_character_owner", () => {
  it("antes da entrega, o jogador não usa a ficha pré-gerada", async () => {
    expect(await pregenOwner()).toBeNull();
    expect(expectError(await movePregen(player, 30)).message).toContain(
      "forbidden",
    );
    // Update na ficha alheia: a RLS filtra (0 linhas)
    await player
      .from("characters")
      .update({ name: "Hack" })
      .eq("id", PREGEN_ID);
    const rows = expectOk(
      await gm.from("characters").select("name").eq("id", PREGEN_ID),
    ) as Array<{ name: string }>;
    expect(rows[0]?.name).toBe("Guerreira Pré-gerada");
  });

  it("jogador não atribui ficha (nem a si mesmo) e não toma a ficha de outro", async () => {
    for (const [client, memberId] of [
      [player, playerMemberId],
      [rival, rivalMemberId],
    ] as const) {
      const err = expectError(await setOwner(client, memberId));
      expect(err.code).toBe("42501");
    }
    // Tomar a ficha do rival: nem pela RPC, nem por update direto da coluna
    const viaRpc = expectError(
      await player.rpc("set_character_owner", {
        p_character_id: RIVAL_CHAR_ID,
        p_member_id: playerMemberId,
      }),
    );
    expect(viaRpc.code).toBe("42501");
    const direct = expectError(
      await player
        .from("characters")
        .update({ owner_member_id: playerMemberId })
        .eq("id", RIVAL_CHAR_ID),
    );
    expect(direct.code).toBe("42501");
    expect(await pregenOwner()).toBeNull();
  });

  it("gm não entrega ficha a membro de outra campanha", async () => {
    const err = expectError(await setOwner(gm, foreignMemberId));
    expect(err.message).toContain("invalid_member");
  });

  it("gm entrega a ficha: dono e tokens (visível e oculto) mudam na mesma transação", async () => {
    const result = expectOk(await setOwner(gm, playerMemberId)) as {
      owner_member_id: string;
    };
    expect(result.owner_member_id).toBe(playerMemberId);
    expect(await pregenOwner()).toBe(playerMemberId);
    expect(await tokenOwner(gm, SCENE_ID, "tok-pregen")).toBe(playerMemberId);
    expect(await hiddenTokenOwner()).toBe(playerMemberId);
    // Outros tokens não mudam
    expect(await tokenOwner(gm, SCENE_ID, "tok-rival")).toBe(rivalMemberId);
  });

  it("depois da entrega, o jogador move o token e rola com a ficha", async () => {
    const moved = expectOk(await movePregen(player, 35)) as SceneOpResult;
    expect(
      moved.tokensState.tokens.find((t) => t.id === "tok-pregen")?.position,
    ).toEqual({ xFeet: 35, yFeet: 20 });

    // Rolagem ligada à ficha + Heroic Inspiration consumida no reroll
    const logId = crypto.randomUUID();
    expectOk(
      await player.from("roll_logs").insert({
        id: logId,
        campaign_id: campaignId,
        author_member_id: playerMemberId,
        author_name: "Guerreira Pré-gerada",
        author_role: "player",
        visibility: "public",
        kind: "roll",
        payload: {
          text: "Ataque",
          characterId: PREGEN_ID,
          rollResult: rollDice("1d20 + 5"),
        },
      }),
    );
    const reroll = expectOk(
      await player.rpc("reroll_die_with_inspiration", {
        p_log_id: logId,
        p_group_index: 0,
        p_die_index: 0,
      }),
    ) as { consumedCharacterId: string | null };
    expect(reroll.consumedCharacterId).toBe(PREGEN_ID);

    // Iniciativa com a ficha recebida
    const encounter = expectOk(
      await player.rpc("upsert_own_initiative", {
        p_campaign_id: campaignId,
        p_character_id: PREGEN_ID,
        p_initiative_total: 17,
        p_dex_modifier: 2,
        p_token_id: null,
        p_scene_id: SCENE_ID,
      }),
    ) as CombatEncounterState;
    expect(
      encounter.combatants.find((c) => c.characterId === PREGEN_ID)?.tokenId,
    ).toBe("tok-pregen");

    // E edita a própria ficha
    expectOk(
      await player
        .from("characters")
        .update({ name: "Lyra, a Guerreira" })
        .eq("id", PREGEN_ID),
    );
  });

  it("o rival não move o token nem pega a ficha entregue ao jogador", async () => {
    expect(expectError(await movePregen(rival, 0)).message).toContain(
      "forbidden",
    );
    expect(expectError(await setOwner(rival, rivalMemberId)).code).toBe(
      "42501",
    );
    expect(await pregenOwner()).toBe(playerMemberId);
  });

  it("gm retoma a ficha (sem dono): tokens voltam a null e o jogador perde o controle", async () => {
    expectOk(await setOwner(gm, null));
    expect(await pregenOwner()).toBeNull();
    expect(await tokenOwner(gm, SCENE_ID, "tok-pregen")).toBeNull();
    expect(await hiddenTokenOwner()).toBeNull();
    expect(expectError(await movePregen(player, 40)).message).toContain(
      "forbidden",
    );
  });
});
