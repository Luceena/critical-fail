import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type {
  CombatEncounterState,
  CombatantEntry,
  SceneToken,
  TacticalScene,
  TokensStateData,
} from "@/types";
import {
  expectError,
  expectOk,
  newAnonymousUser,
  newClient,
} from "./supabaseLocal";

/**
 * Testes de RLS e RPCs contra o Supabase local (`npx supabase start`).
 * Não rodam no CI comum: `npm run test:rls`.
 *
 * Atores: gm (cria a campanha), player (entra pelo código), outsider
 * (usuário anônimo sem vínculo) e anon (sem sessão).
 */

interface MemberRow {
  id: string;
  campaign_id: string;
  user_id: string;
  role: "gm" | "player";
}

interface CampaignRow {
  id: string;
  name: string;
  invite_code: string;
  encounter_state: CombatEncounterState;
}

interface Membership {
  campaign: CampaignRow;
  member: MemberRow;
  created: boolean;
}

interface LogRow {
  id: string;
  visibility: "public" | "gm_only" | "blind";
  author_member_id: string | null;
  payload: Record<string, unknown>;
}

const INVITE_ALPHABET = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8,}$/;

let gm: SupabaseClient;
let player: SupabaseClient;
let outsider: SupabaseClient;
let anon: SupabaseClient;
let campaign: CampaignRow;
let gmMember: MemberRow;
let playerMember: MemberRow;

const SCENE_ID = crypto.randomUUID();
const GM_CHAR_ID = crypto.randomUUID();
const PLAYER_CHAR_ID = crypto.randomUUID();

function token(id: string, extra: Partial<SceneToken> = {}): SceneToken {
  return {
    id,
    name: id,
    position: { xFeet: 10, yFeet: 10 },
    sizeFeet: 5,
    hpCurrent: 10,
    hpMax: 10,
    hpTemp: 0,
    exhaustion: 0,
    heroicInspiration: false,
    disposition: "hostile",
    color: "#ef4444",
    ...extra,
  };
}

function sceneFixture(campaignId: string): TacticalScene {
  return {
    id: SCENE_ID,
    campaignId,
    name: "Cripta",
    mapImageUrl: null,
    gridSizePx: 52,
    gridOffsetX: 0,
    gridOffsetY: 0,
    fogState: { enabled: true, revealedCells: [] },
    tokensState: {
      tokens: [
        token("tok-hero", {
          characterId: PLAYER_CHAR_ID,
          disposition: "ally",
        }),
        token("tok-ogro"),
        token("tok-goblin", { hiddenFromPlayers: true }),
      ],
      templates: [
        {
          id: "tpl-hero-aura",
          kind: "Emanation",
          color: "#f59e0b",
          originFeet: { xFeet: 12.5, yFeet: 12.5 },
          sizeFeet: 10,
          rotationDeg: 0,
          attachedTokenId: "tok-hero",
          casterCharacterId: PLAYER_CHAR_ID,
          concentrationLinked: true,
        },
        {
          id: "tpl-gm",
          kind: "Sphere",
          color: "#ef4444",
          originFeet: { xFeet: 30, yFeet: 30 },
          sizeFeet: 20,
          rotationDeg: 0,
          casterCharacterId: GM_CHAR_ID,
        },
      ],
    },
  };
}

function combatant(
  id: string,
  extra: Partial<CombatantEntry> = {},
): CombatantEntry {
  return {
    id,
    tokenId: null,
    characterId: null,
    name: id,
    disposition: "hostile",
    initiativeTotal: 10,
    dexModifier: 0,
    tieBreakerOrder: 0,
    conditions: [],
    ...extra,
  };
}

function encounterFixture(activeTurnIndex: number): CombatEncounterState {
  return {
    active: true,
    sceneId: SCENE_ID,
    round: 3,
    activeTurnIndex,
    combatants: [
      combatant("c-hero", {
        tokenId: "tok-hero",
        characterId: PLAYER_CHAR_ID,
        disposition: "ally",
        initiativeTotal: 18,
      }),
      combatant("c-goblin", {
        tokenId: "tok-goblin",
        hiddenFromPlayers: true,
        initiativeTotal: 15,
        conditions: [
          { key: "Poisoned", remainingRounds: 1 },
          { key: "Prone", remainingRounds: null },
          { key: "Frightened", remainingRounds: 3 },
        ],
      }),
      combatant("c-ogro", { tokenId: "tok-ogro", initiativeTotal: 8 }),
    ],
  };
}

async function sceneTokensAs(client: SupabaseClient): Promise<string[]> {
  const rows = expectOk(
    await client
      .from("scenes")
      .select("tokens_state")
      .eq("id", SCENE_ID)
      .returns<Array<{ tokens_state: TokensStateData }>>(),
  );
  return (rows[0]?.tokens_state.tokens ?? []).map((t) => t.id);
}

async function insertLog(
  client: SupabaseClient,
  author: MemberRow,
  visibility: LogRow["visibility"],
  text: string,
  overrides: Record<string, unknown> = {},
) {
  return client.from("roll_logs").insert({
    id: crypto.randomUUID(),
    campaign_id: campaign.id,
    author_member_id: author.id,
    author_name: author.role === "gm" ? "Mestre" : "Lyra",
    author_role: author.role,
    visibility,
    kind: "roll",
    payload: { text, rollResult: { total: 17 } },
    ...overrides,
  });
}

beforeAll(async () => {
  ({ client: gm } = await newAnonymousUser());
  ({ client: player } = await newAnonymousUser());
  ({ client: outsider } = await newAnonymousUser());
  anon = newClient();

  const created = expectOk(
    await gm.rpc("create_campaign", {
      p_name: "Mesa de Teste RLS",
      p_default_unit: "ft",
      p_display_name: "Mestre",
      p_color: "#f59e0b",
    }),
  ) as Membership;
  campaign = created.campaign;
  gmMember = created.member;

  const joined = expectOk(
    await player.rpc("join_campaign", {
      p_invite_code: ` ${campaign.invite_code.toLowerCase()} `,
      p_display_name: "Lyra",
      p_color: "#10b981",
    }),
  ) as Membership;
  playerMember = joined.member;

  expectOk(
    await gm.from("characters").insert({
      id: GM_CHAR_ID,
      campaign_id: campaign.id,
      owner_member_id: null,
      name: "NPC do Mestre",
      sheet_data: {
        name: "NPC do Mestre",
        actionEconomy: { actionUsed: true },
      },
    }),
  );
  expectOk(
    await player.from("characters").insert({
      id: PLAYER_CHAR_ID,
      campaign_id: campaign.id,
      owner_member_id: playerMember.id,
      name: "Lyra",
      sheet_data: { name: "Lyra", actionEconomy: { actionUsed: true } },
    }),
  );
  expectOk(
    await gm.rpc("gm_save_scene", { p_scene: sceneFixture(campaign.id) }),
  );
  expectOk(
    await gm.rpc("gm_save_encounter", {
      p_campaign_id: campaign.id,
      p_full: encounterFixture(0),
    }),
  );

  expectOk(await insertLog(gm, gmMember, "public", "gm-public"));
  expectOk(await insertLog(gm, gmMember, "gm_only", "gm-secret"));
  expectOk(await insertLog(gm, gmMember, "blind", "gm-blind"));
  expectOk(await insertLog(player, playerMember, "gm_only", "player-whisper"));
  expectOk(await insertLog(player, playerMember, "blind", "player-blind"));
});

describe("papéis atribuídos pelo servidor", () => {
  it("quem cria é gm; quem entra pelo código é player (idempotente)", async () => {
    expect(gmMember.role).toBe("gm");
    expect(playerMember.role).toBe("player");

    const again = expectOk(
      await player.rpc("join_campaign", {
        p_invite_code: campaign.invite_code,
        p_display_name: "Lyra",
        p_color: "#10b981",
      }),
    ) as Membership;
    expect(again.member.id).toBe(playerMember.id);
    expect(again.member.role).toBe("player");
  });

  it("código de convite tem 8+ caracteres sem ambíguos e é único", async () => {
    expect(campaign.invite_code).toMatch(INVITE_ALPHABET);
    const codes = new Set<string>([campaign.invite_code]);
    for (let i = 0; i < 15; i += 1) {
      const res = expectOk(
        await outsider.rpc("create_campaign", {
          p_name: `Extra ${i}`,
          p_default_unit: "m",
          p_display_name: "Outro",
          p_color: "#38bdf8",
        }),
      ) as Membership;
      expect(res.campaign.invite_code).toMatch(INVITE_ALPHABET);
      codes.add(res.campaign.invite_code);
    }
    expect(codes.size).toBe(16);
  });

  it("código inexistente: campaign_not_found", async () => {
    const err = expectError(
      await outsider.rpc("join_campaign", {
        p_invite_code: "ZZZZZZZZ",
        p_display_name: "X",
        p_color: "#38bdf8",
      }),
    );
    expect(err.message).toContain("campaign_not_found");
  });

  it("Mesa demo: reabre a mesma campanha demo do usuário", async () => {
    const { client } = await newAnonymousUser();
    const first = expectOk(
      await client.rpc("open_or_create_demo_campaign", {
        p_display_name: "Mestre",
        p_color: "#f59e0b",
      }),
    ) as Membership;
    const second = expectOk(
      await client.rpc("open_or_create_demo_campaign", {
        p_display_name: "Mestre",
        p_color: "#f59e0b",
      }),
    ) as Membership;
    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.campaign.id).toBe(first.campaign.id);
    expect(second.member.role).toBe("gm");
  });
});

describe("sem sessão (anon)", () => {
  const RPCS: Array<[string, Record<string, unknown>]> = [
    [
      "create_campaign",
      {
        p_name: "x",
        p_default_unit: "ft",
        p_display_name: "x",
        p_color: "#ffffff",
      },
    ],
    [
      "open_or_create_demo_campaign",
      { p_display_name: "x", p_color: "#ffffff" },
    ],
    [
      "join_campaign",
      { p_invite_code: "ABCDEFGH", p_display_name: "x", p_color: "#ffffff" },
    ],
    ["get_my_membership", { p_campaign_id: "x" }],
    ["set_member_role", { p_member_id: "x", p_role: "gm" }],
    ["fetch_room_logs", { p_campaign_id: "x", p_limit: 10 }],
    ["gm_save_scene", { p_scene: {} }],
    ["set_token_hidden", { p_scene_id: "x", p_token_id: "x", p_hidden: true }],
    ["gm_save_encounter", { p_campaign_id: "x", p_full: {} }],
    ["player_scene_op", { p_scene_id: "x", p_op: {} }],
    [
      "upsert_own_initiative",
      {
        p_campaign_id: "x",
        p_character_id: "x",
        p_initiative_total: 1,
        p_dex_modifier: 0,
        p_token_id: null,
        p_scene_id: null,
      },
    ],
    ["end_own_turn", { p_campaign_id: "x" }],
    ["project_encounter", { p_full: {}, p_hidden_token_ids: [] }],
    ["advance_encounter_turn", { p_state: {} }],
    ["tick_conditions", { p_conditions: [] }],
    ["my_member_id", { p_campaign_id: "x" }],
    ["is_campaign_gm", { p_campaign_id: "x" }],
    ["is_campaign_member", { p_campaign_id: "x" }],
    ["my_campaign_role", { p_campaign_id: "x" }],
  ];

  it.each(RPCS)("RPC %s é negada com erro de permissão", async (fn, args) => {
    const err = expectError(await anon.rpc(fn, args));
    expect(err.code).toBe("42501");
  });

  it.each([
    "campaigns",
    "campaign_members",
    "characters",
    "scenes",
    "roll_logs",
    "scene_gm_layers",
    "campaign_gm_private",
  ])("tabela %s não é legível", async (table) => {
    const err = expectError(await anon.from(table).select("*"));
    expect(err.code).toBe("42501");
  });
});

describe("funções internas não são expostas nem a usuários autenticados", () => {
  it.each([
    ["generate_invite_code", { p_length: 8 }],
    [
      "insert_campaign_with_gm",
      {
        p_name: "x",
        p_default_unit: "ft",
        p_display_name: "x",
        p_color: "#ffffff",
        p_is_demo: false,
      },
    ],
    ["refresh_encounter_projection", { p_campaign_id: "x" }],
    ["campaign_hidden_token_ids", { p_campaign_id: "x" }],
    [
      "member_owns_character",
      { p_campaign_id: "x", p_character_id: "x", p_member_id: "x" },
    ],
    [
      "member_owns_token",
      { p_campaign_id: "x", p_token: {}, p_member_id: "x" },
    ],
    ["assert_member_fields", { p_display_name: "x", p_color: "#ffffff" }],
  ] as Array<[string, Record<string, unknown>]>)("%s", async (fn, args) => {
    const err = expectError(await player.rpc(fn, args));
    expect(err.code).toBe("42501");
  });
});

describe("usuário sem vínculo (outsider)", () => {
  it("não lê campanha, cena, logs nem vínculo", async () => {
    expect(
      expectOk(
        await outsider.from("campaigns").select("id").eq("id", campaign.id),
      ),
    ).toEqual([]);
    expect(await sceneTokensAs(outsider)).toEqual([]);
    expect(
      expectOk(
        await outsider.rpc("fetch_room_logs", {
          p_campaign_id: campaign.id,
          p_limit: 50,
        }),
      ),
    ).toEqual([]);
    expect(
      expectOk(
        await outsider.rpc("get_my_membership", { p_campaign_id: campaign.id }),
      ),
    ).toBeNull();
  });

  it("não escreve na cena", async () => {
    const err = expectError(
      await outsider.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: { kind: "move_token", tokenId: "tok-ogro", xFeet: 0, yFeet: 0 },
      }),
    );
    expect(err.message).toContain("forbidden");
  });
});

describe("player: leitura", () => {
  it("não lê a camada secreta do Mestre nem o encontro completo", async () => {
    expect(expectOk(await player.from("scene_gm_layers").select("*"))).toEqual(
      [],
    );
    expect(
      expectOk(await player.from("campaign_gm_private").select("*")),
    ).toEqual([]);
  });

  it("não vê token oculto na cena", async () => {
    const ids = await sceneTokensAs(player);
    expect(ids).toEqual(expect.arrayContaining(["tok-hero", "tok-ogro"]));
    expect(ids).not.toContain("tok-goblin");
  });

  it("não vê combatente oculto no encontro", async () => {
    const rows = expectOk(
      await player
        .from("campaigns")
        .select("encounter_state")
        .eq("id", campaign.id)
        .returns<Array<{ encounter_state: CombatEncounterState }>>(),
    );
    const names = rows[0]!.encounter_state.combatants.map((c) => c.id);
    expect(names).toEqual(["c-hero", "c-ogro"]);
  });

  it("roll_logs direto: vê públicos e o próprio gm_only; nunca blind nem gm_only do Mestre", async () => {
    const rows = expectOk(
      await player
        .from("roll_logs")
        .select("id, visibility, author_member_id, payload")
        .eq("campaign_id", campaign.id)
        .returns<LogRow[]>(),
    );
    const texts = rows.map((r) => r.payload.text).sort();
    expect(texts).toEqual(["gm-public", "player-whisper"]);
  });

  it("fetch_room_logs: blind vem mascarado (sem resultado) e gm_only do Mestre some", async () => {
    const rows = expectOk(
      await player.rpc("fetch_room_logs", {
        p_campaign_id: campaign.id,
        p_limit: 50,
      }),
    ) as LogRow[];
    const byText = new Map(rows.map((r) => [String(r.payload.text), r]));
    expect(byText.has("gm-secret")).toBe(false);
    expect(byText.get("player-whisper")?.payload.rollResult).toBeDefined();
    for (const blindText of ["gm-blind", "player-blind"]) {
      const row = byText.get(blindText);
      expect(row?.visibility).toBe("blind");
      expect(row?.payload.rollResult).toBeUndefined();
      expect(row?.payload.masked).toBe(true);
    }
  });
});

describe("player: escrita negada", () => {
  it("não atualiza cena, campanha nem o próprio papel", async () => {
    expectError(
      await player.from("scenes").update({ name: "Hack" }).eq("id", SCENE_ID),
    );
    await player
      .from("campaigns")
      .update({ name: "Hack" })
      .eq("id", campaign.id);
    const err = expectError(
      await player
        .from("campaign_members")
        .update({ role: "gm" })
        .eq("id", playerMember.id),
    );
    expect(err.code).toBe("42501");

    const gmView = expectOk(
      await gm.from("campaigns").select("name").eq("id", campaign.id),
    ) as Array<{ name: string }>;
    expect(gmView[0]?.name).toBe("Mesa de Teste RLS");
  });

  it("não forja log como gm nem como outro membro", async () => {
    expectError(
      await insertLog(player, playerMember, "public", "forjado", {
        author_role: "gm",
      }),
    );
    expectError(
      await insertLog(player, playerMember, "public", "forjado", {
        author_member_id: gmMember.id,
      }),
    );
  });

  it("não chama RPCs do Mestre", async () => {
    for (const [fn, args] of [
      ["set_member_role", { p_member_id: playerMember.id, p_role: "gm" }],
      [
        "set_token_hidden",
        { p_scene_id: SCENE_ID, p_token_id: "tok-ogro", p_hidden: false },
      ],
      ["gm_save_scene", { p_scene: sceneFixture(campaign.id) }],
      [
        "gm_save_encounter",
        { p_campaign_id: campaign.id, p_full: encounterFixture(0) },
      ],
    ] as Array<[string, Record<string, unknown>]>) {
      const err = expectError(await player.rpc(fn, args));
      expect(err.message).toContain("forbidden");
    }
  });

  it("não move token de inimigo nem token oculto", async () => {
    const ogro = expectError(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: { kind: "move_token", tokenId: "tok-ogro", xFeet: 0, yFeet: 0 },
      }),
    );
    expect(ogro.message).toContain("forbidden");
    const goblin = expectError(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: { kind: "move_token", tokenId: "tok-goblin", xFeet: 0, yFeet: 0 },
      }),
    );
    expect(goblin.message).toContain("token_not_found");
  });

  it("não usa personagem nem template alheio", async () => {
    for (const op of [
      {
        kind: "add_own_token",
        token: token("tok-npc", { characterId: GM_CHAR_ID }),
      },
      {
        kind: "place_template",
        template: {
          id: "tpl-x",
          kind: "Sphere",
          color: "#fff000",
          originFeet: { xFeet: 0, yFeet: 0 },
          sizeFeet: 10,
          rotationDeg: 0,
          casterCharacterId: GM_CHAR_ID,
        },
      },
      { kind: "remove_own_template", templateId: "tpl-gm" },
      {
        kind: "set_own_concentration",
        characterId: GM_CHAR_ID,
        isConcentrating: false,
      },
    ]) {
      const err = expectError(
        await player.rpc("player_scene_op", { p_scene_id: SCENE_ID, p_op: op }),
      );
      expect(err.message).toContain("forbidden");
    }
  });

  it("não edita ficha do Mestre nem troca o dono da própria", async () => {
    await player
      .from("characters")
      .update({ name: "Hack" })
      .eq("id", GM_CHAR_ID);
    const gmChar = expectOk(
      await gm.from("characters").select("name").eq("id", GM_CHAR_ID),
    ) as Array<{ name: string }>;
    expect(gmChar[0]?.name).toBe("NPC do Mestre");

    expectError(
      await player
        .from("characters")
        .update({ owner_member_id: gmMember.id })
        .eq("id", PLAYER_CHAR_ID),
    );
  });

  it("não registra iniciativa de personagem alheio nem encerra turno alheio", async () => {
    const init = expectError(
      await player.rpc("upsert_own_initiative", {
        p_campaign_id: campaign.id,
        p_character_id: GM_CHAR_ID,
        p_initiative_total: 20,
        p_dex_modifier: 0,
        p_token_id: null,
        p_scene_id: SCENE_ID,
      }),
    );
    expect(init.message).toContain("forbidden");

    // Turno do ogro (índice 2 no encontro completo)
    expectOk(
      await gm.rpc("gm_save_encounter", {
        p_campaign_id: campaign.id,
        p_full: encounterFixture(2),
      }),
    );
    const turn = expectError(
      await player.rpc("end_own_turn", { p_campaign_id: campaign.id }),
    );
    expect(turn.message).toContain("forbidden");
  });
});

describe("player: escrita permitida", () => {
  it("move o próprio token (e a Emanation presa a ele)", async () => {
    const state = expectOk(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: { kind: "move_token", tokenId: "tok-hero", xFeet: 25, yFeet: 30 },
      }),
    ) as TokensStateData;
    expect(state.tokens.find((t) => t.id === "tok-hero")?.position).toEqual({
      xFeet: 25,
      yFeet: 30,
    });
    expect(
      state.templates?.find((t) => t.id === "tpl-hero-aura")?.originFeet,
    ).toEqual({ xFeet: 27.5, yFeet: 32.5 });
    expect(state.tokens.map((t) => t.id)).not.toContain("tok-goblin");
  });

  it("marcador de área livre: grava placedByMemberId e só o autor remove", async () => {
    const placed = expectOk(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "place_template",
          template: {
            id: "tpl-free",
            kind: "Cube",
            color: "#22c55e",
            originFeet: { xFeet: 5, yFeet: 5 },
            sizeFeet: 10,
            rotationDeg: 0,
            casterCharacterId: null,
          },
        },
      }),
    ) as TokensStateData;
    expect(
      placed.templates?.find((t) => t.id === "tpl-free")?.placedByMemberId,
    ).toBe(playerMember.id);

    const removed = expectOk(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: { kind: "remove_own_template", templateId: "tpl-free" },
      }),
    ) as TokensStateData;
    expect(removed.templates?.some((t) => t.id === "tpl-free")).toBe(false);
  });

  it("perder concentração remove a Emanation ligada", async () => {
    const state = expectOk(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "set_own_concentration",
          characterId: PLAYER_CHAR_ID,
          isConcentrating: false,
        },
      }),
    ) as TokensStateData;
    expect(state.templates?.some((t) => t.id === "tpl-hero-aura")).toBe(false);
    expect(state.tokens.find((t) => t.id === "tok-hero")?.isConcentrating).toBe(
      false,
    );
  });

  it("edita a própria ficha", async () => {
    expectOk(
      await player
        .from("characters")
        .update({ name: "Lyra, a Sábia" })
        .eq("id", PLAYER_CHAR_ID),
    );
    const rows = expectOk(
      await gm.from("characters").select("name").eq("id", PLAYER_CHAR_ID),
    ) as Array<{ name: string }>;
    expect(rows[0]?.name).toBe("Lyra, a Sábia");
  });
});

describe("gm", () => {
  it("lê a camada secreta e o encontro completo", async () => {
    const layers = expectOk(
      await gm
        .from("scene_gm_layers")
        .select("hidden_tokens")
        .eq("scene_id", SCENE_ID),
    ) as Array<{ hidden_tokens: SceneToken[] }>;
    expect(layers[0]?.hidden_tokens.map((t) => t.id)).toEqual(["tok-goblin"]);
    const priv = expectOk(
      await gm
        .from("campaign_gm_private")
        .select("encounter_full")
        .eq("campaign_id", campaign.id),
    ) as Array<{ encounter_full: CombatEncounterState }>;
    expect(priv[0]?.encounter_full.combatants).toHaveLength(3);
  });

  it("set_token_hidden move o token entre as tabelas e reprojeta o encontro", async () => {
    expectOk(
      await gm.rpc("set_token_hidden", {
        p_scene_id: SCENE_ID,
        p_token_id: "tok-ogro",
        p_hidden: true,
      }),
    );
    expect(await sceneTokensAs(player)).not.toContain("tok-ogro");
    const rows = expectOk(
      await player
        .from("campaigns")
        .select("encounter_state")
        .eq("id", campaign.id),
    ) as Array<{ encounter_state: CombatEncounterState }>;
    expect(rows[0]!.encounter_state.combatants.map((c) => c.id)).toEqual([
      "c-hero",
    ]);

    expectOk(
      await gm.rpc("set_token_hidden", {
        p_scene_id: SCENE_ID,
        p_token_id: "tok-ogro",
        p_hidden: false,
      }),
    );
    expect(await sceneTokensAs(player)).toContain("tok-ogro");
    const layers = expectOk(
      await gm
        .from("scene_gm_layers")
        .select("hidden_tokens")
        .eq("scene_id", SCENE_ID),
    ) as Array<{ hidden_tokens: SceneToken[] }>;
    expect(layers[0]?.hidden_tokens.map((t) => t.id)).toEqual(["tok-goblin"]);
  });

  it("promove e rebaixa; não deixa a mesa sem Mestre", async () => {
    const lastGm = expectError(
      await gm.rpc("set_member_role", {
        p_member_id: gmMember.id,
        p_role: "player",
      }),
    );
    expect(lastGm.message).toContain("last_gm");

    expectOk(
      await gm.rpc("set_member_role", {
        p_member_id: playerMember.id,
        p_role: "gm",
      }),
    );
    const layers = expectOk(
      await player
        .from("scene_gm_layers")
        .select("scene_id")
        .eq("scene_id", SCENE_ID),
    ) as unknown[];
    expect(layers).toHaveLength(1);

    expectOk(
      await gm.rpc("set_member_role", {
        p_member_id: playerMember.id,
        p_role: "player",
      }),
    );
    expect(
      expectOk(await player.from("scene_gm_layers").select("scene_id")),
    ).toEqual([]);
  });
});
