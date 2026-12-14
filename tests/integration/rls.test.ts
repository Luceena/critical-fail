import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type {
  CombatEncounterState,
  CombatantEntry,
  SceneToken,
  TacticalScene,
  TokensStateData,
} from "@/types";
import { rerollDie, rollDice, type RollResult } from "@/engine/dice";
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

interface SceneOpResult {
  tokensState: TokensStateData;
  templateId: string | null;
  drawingId?: string | null;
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
          id: "tpl-goblin-aura",
          kind: "Emanation",
          color: "#7c3aed",
          originFeet: { xFeet: 12.5, yFeet: 12.5 },
          sizeFeet: 10,
          rotationDeg: 0,
          attachedTokenId: "tok-goblin",
          casterCharacterId: null,
        },
        {
          id: "tpl-ogro-aura",
          kind: "Emanation",
          color: "#dc2626",
          originFeet: { xFeet: 12.5, yFeet: 12.5 },
          sizeFeet: 5,
          rotationDeg: 0,
          attachedTokenId: "tok-ogro",
          casterCharacterId: null,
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
    await gm
      .from("campaigns")
      .update({ active_scene_id: SCENE_ID })
      .eq("id", campaign.id),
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
    [
      "reroll_die_with_inspiration",
      { p_log_id: "x", p_group_index: 0, p_die_index: 0 },
    ],
    ["finalize_dice_group", { p_group: {} }],
    ["set_character_owner", { p_character_id: "x", p_member_id: null }],
    ["finalize_roll_result", { p_result: {} }],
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
    ["roll_server_die", { p_sides: 20 }],
    [
      "retag_character_tokens",
      { p_tokens: [], p_character_id: "x", p_member_id: null },
    ],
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
    ) as SceneOpResult;
    expect(
      state.tokensState.tokens.find((t) => t.id === "tok-hero")?.position,
    ).toEqual({
      xFeet: 25,
      yFeet: 30,
    });
    expect(
      state.tokensState.templates?.find((t) => t.id === "tpl-hero-aura")
        ?.originFeet,
    ).toEqual({ xFeet: 27.5, yFeet: 32.5 });
    expect(state.tokensState.tokens.map((t) => t.id)).not.toContain(
      "tok-goblin",
    );
  });

  it("marcador de área livre: id gerado no servidor, grava placedByMemberId e só o autor remove", async () => {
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
    ) as SceneOpResult;
    // O id enviado pelo cliente é ignorado
    expect(placed.templateId).toMatch(/^[0-9a-f-]{36}$/);
    expect(placed.templateId).not.toBe("tpl-free");
    expect(
      placed.tokensState.templates?.some((t) => t.id === "tpl-free"),
    ).toBe(false);
    const serverTemplate = placed.tokensState.templates?.find(
      (t) => t.id === placed.templateId,
    );
    expect(serverTemplate?.placedByMemberId).toBe(playerMember.id);

    const removed = expectOk(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "remove_own_template",
          templateId: placed.templateId,
        },
      }),
    ) as SceneOpResult;
    expect(
      removed.tokensState.templates?.some((t) => t.id === placed.templateId),
    ).toBe(false);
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
    ) as SceneOpResult;
    expect(
      state.tokensState.templates?.some((t) => t.id === "tpl-hero-aura"),
    ).toBe(false);
    expect(
      state.tokensState.tokens.find((t) => t.id === "tok-hero")
        ?.isConcentrating,
    ).toBe(false);
  });

  it("elevação e desenhos livres: whitelist no servidor, id/autoria forçados e bloqueio de exclusão alheia", async () => {
    const elevated = expectOk(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "set_token_elevation",
          tokenId: "tok-hero",
          elevationFeet: 20,
        },
      }),
    ) as SceneOpResult;
    expect(
      elevated.tokensState.tokens.find((t) => t.id === "tok-hero")
        ?.elevationFeet,
    ).toBe(20);

    const forbiddenElev = expectError(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "set_token_elevation",
          tokenId: "tok-ogro",
          elevationFeet: 15,
        },
      }),
    );
    expect(forbiddenElev.message).toContain("forbidden");

    const added = expectOk(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "add_drawing",
          drawing: {
            id: "id-falso-cliente",
            kind: "arrow",
            color: "#ef4444",
            strokeWidthPx: 4,
            fromFeet: { xFeet: 5, yFeet: 5 },
            toFeet: { xFeet: 25, yFeet: 10 },
            authorMemberId: gmMember.id,
            injectedPayload: "ignorado",
          },
        },
      }),
    ) as SceneOpResult;
    expect(added.drawingId).toMatch(/^[0-9a-f-]{36}$/);
    expect(added.drawingId).not.toBe("id-falso-cliente");
    const serverDrawing = added.tokensState.drawings?.find(
      (d) => d.id === added.drawingId,
    ) as Record<string, unknown> | undefined;
    expect(serverDrawing?.authorMemberId).toBe(playerMember.id);
    expect(serverDrawing).not.toHaveProperty("injectedPayload");

    const badDrawing = expectError(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "add_drawing",
          drawing: {
            id: "d-bad",
            kind: "freehand",
            color: "#fff",
            strokeWidthPx: 3,
            pointsFeet: [0, 0, 999999, 10],
          },
        },
      }),
    );
    expect(badDrawing.message).toContain("invalid_drawing");

    const gmAdded = expectOk(
      await gm.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "add_drawing",
          drawing: {
            id: "gm-note",
            kind: "text",
            color: "#f59e0b",
            positionFeet: { xFeet: 15, yFeet: 15 },
            text: "Alçapão",
          },
        },
      }),
    ) as SceneOpResult;
    const forbiddenRemove = expectError(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "remove_own_drawing",
          drawingId: gmAdded.drawingId,
        },
      }),
    );
    expect(forbiddenRemove.message).toContain("forbidden");

    const playerRemoved = expectOk(
      await player.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "remove_own_drawing",
          drawingId: added.drawingId,
        },
      }),
    ) as SceneOpResult;
    expect(
      playerRemoved.tokensState.drawings?.some((d) => d.id === added.drawingId),
    ).toBe(false);

    const gmRemoved = expectOk(
      await gm.rpc("player_scene_op", {
        p_scene_id: SCENE_ID,
        p_op: {
          kind: "remove_own_drawing",
          drawingId: gmAdded.drawingId,
        },
      }),
    ) as SceneOpResult;
    expect(
      gmRemoved.tokensState.drawings?.some((d) => d.id === gmAdded.drawingId),
    ).toBe(false);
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

describe("revisão do PR #3", () => {
  async function playerTemplateIds(): Promise<string[]> {
    const rows = expectOk(
      await player
        .from("scenes")
        .select("tokens_state")
        .eq("id", SCENE_ID)
        .returns<Array<{ tokens_state: TokensStateData }>>(),
    );
    return (rows[0]?.tokens_state.templates ?? []).map((t) => t.id);
  }

  async function gmHiddenTemplateIds(): Promise<string[]> {
    const rows = expectOk(
      await gm
        .from("scene_gm_layers")
        .select("hidden_templates")
        .eq("scene_id", SCENE_ID),
    ) as Array<{ hidden_templates: Array<{ id: string }> }>;
    return (rows[0]?.hidden_templates ?? []).map((t) => t.id);
  }

  it("1. template preso a token oculto fica na camada do Mestre", async () => {
    expect(await playerTemplateIds()).not.toContain("tpl-goblin-aura");
    expect(await gmHiddenTemplateIds()).toEqual(["tpl-goblin-aura"]);
  });

  it("1. set_token_hidden leva e traz os templates presos ao token", async () => {
    expect(await playerTemplateIds()).toContain("tpl-ogro-aura");

    expectOk(
      await gm.rpc("set_token_hidden", {
        p_scene_id: SCENE_ID,
        p_token_id: "tok-ogro",
        p_hidden: true,
      }),
    );
    expect(await playerTemplateIds()).not.toContain("tpl-ogro-aura");
    expect(await gmHiddenTemplateIds()).toContain("tpl-ogro-aura");

    expectOk(
      await gm.rpc("set_token_hidden", {
        p_scene_id: SCENE_ID,
        p_token_id: "tok-goblin",
        p_hidden: false,
      }),
    );
    expect(await playerTemplateIds()).toContain("tpl-goblin-aura");

    // Restaura o estado inicial
    expectOk(
      await gm.rpc("set_token_hidden", {
        p_scene_id: SCENE_ID,
        p_token_id: "tok-goblin",
        p_hidden: true,
      }),
    );
    expectOk(
      await gm.rpc("set_token_hidden", {
        p_scene_id: SCENE_ID,
        p_token_id: "tok-ogro",
        p_hidden: false,
      }),
    );
    expect(await playerTemplateIds()).toContain("tpl-ogro-aura");
    expect(await playerTemplateIds()).not.toContain("tpl-goblin-aura");
    expect(await gmHiddenTemplateIds()).toEqual(["tpl-goblin-aura"]);
  });

  it("2. jogador só lê a cena ativa; Mestre lê todas", async () => {
    const otherSceneId = crypto.randomUUID();
    expectOk(
      await gm.rpc("gm_save_scene", {
        p_scene: {
          ...sceneFixture(campaign.id),
          id: otherSceneId,
          name: "Torre (próxima sessão)",
        },
      }),
    );

    const playerScenes = expectOk(
      await player.from("scenes").select("id").eq("campaign_id", campaign.id),
    ) as Array<{ id: string }>;
    expect(playerScenes.map((r) => r.id)).toEqual([SCENE_ID]);
    const gmScenes = expectOk(
      await gm.from("scenes").select("id").eq("campaign_id", campaign.id),
    ) as Array<{ id: string }>;
    expect(gmScenes.map((r) => r.id).sort()).toEqual(
      [SCENE_ID, otherSceneId].sort(),
    );

    // Também não escreve em cena inativa
    const op = expectError(
      await player.rpc("player_scene_op", {
        p_scene_id: otherSceneId,
        p_op: { kind: "move_token", tokenId: "tok-hero", xFeet: 0, yFeet: 0 },
      }),
    );
    expect(op.message).toContain("forbidden");

    // Ao ativar a outra cena, o jogador passa a ler só ela
    expectOk(
      await gm
        .from("campaigns")
        .update({ active_scene_id: otherSceneId })
        .eq("id", campaign.id),
    );
    const afterSwitch = expectOk(
      await player.from("scenes").select("id").eq("campaign_id", campaign.id),
    ) as Array<{ id: string }>;
    expect(afterSwitch.map((r) => r.id)).toEqual([otherSceneId]);

    expectOk(await gm.from("scenes").delete().eq("id", otherSceneId));
    expectOk(
      await gm
        .from("campaigns")
        .update({ active_scene_id: SCENE_ID })
        .eq("id", campaign.id),
    );
  });

  describe("3. roll_logs: sem update direto do autor; reroll no servidor", () => {
    const ownLogId = crypto.randomUUID();
    const ownLogNoInspirationId = crypto.randomUUID();
    const gmLogId = crypto.randomUUID();
    const ownBlindId = crypto.randomUUID();
    const originalRoll = rollDice("1d20 + 4");

    interface RerollResult {
      log: LogRow;
      consumedCharacterId: string | null;
    }

    async function readLog(id: string): Promise<LogRow> {
      const rows = expectOk(
        await gm
          .from("roll_logs")
          .select("id, visibility, author_member_id, payload")
          .eq("id", id),
      ) as LogRow[];
      return rows[0]!;
    }

    async function playerHasInspiration(): Promise<boolean> {
      const rows = expectOk(
        await gm
          .from("characters")
          .select("sheet_data")
          .eq("id", PLAYER_CHAR_ID),
      ) as Array<{ sheet_data: { heroicInspiration?: boolean } }>;
      return Boolean(rows[0]?.sheet_data.heroicInspiration);
    }

    /** O jogador marca/desmarca a Heroic Inspiration na própria ficha. */
    async function setPlayerInspiration(value: boolean): Promise<void> {
      const rows = expectOk(
        await player
          .from("characters")
          .select("sheet_data")
          .eq("id", PLAYER_CHAR_ID),
      ) as Array<{ sheet_data: Record<string, unknown> }>;
      expectOk(
        await player
          .from("characters")
          .update({
            sheet_data: { ...rows[0]!.sheet_data, heroicInspiration: value },
          })
          .eq("id", PLAYER_CHAR_ID),
      );
    }

    function reroll(client: SupabaseClient, logId: string, groupIndex = 0) {
      return client.rpc("reroll_die_with_inspiration", {
        p_log_id: logId,
        p_group_index: groupIndex,
        p_die_index: 0,
      });
    }

    beforeAll(async () => {
      const base = {
        campaign_id: campaign.id,
        kind: "roll",
        payload: {
          text: "Ataque",
          characterId: PLAYER_CHAR_ID,
          rollResult: originalRoll,
          d20Test: { kind: "attack", rollMode: "normal", target: 15 },
        },
      };
      const asPlayer = {
        author_member_id: playerMember.id,
        author_name: "Lyra",
        author_role: "player",
      };
      for (const [id, visibility] of [
        [ownLogId, "public"],
        [ownLogNoInspirationId, "public"],
        [ownBlindId, "blind"],
      ] as const) {
        expectOk(
          await player
            .from("roll_logs")
            .insert({ ...base, ...asPlayer, id, visibility }),
        );
      }
      expectOk(
        await gm.from("roll_logs").insert({
          ...base,
          payload: { text: "Garra", rollResult: originalRoll },
          id: gmLogId,
          author_member_id: gmMember.id,
          author_name: "Mestre",
          author_role: "gm",
          visibility: "public",
        }),
      );
      await setPlayerInspiration(true);
    });

    it("player não altera o total da própria rolagem via update", async () => {
      const forged = { ...originalRoll, total: 99, isCriticalSuccess: true };
      const res = await player
        .from("roll_logs")
        .update({ payload: { text: "Ataque", rollResult: forged } })
        .eq("id", ownLogId)
        .select("id");
      // A RLS filtra a linha: nada é atualizado
      expect(res.data ?? []).toEqual([]);
      const stored = await readLog(ownLogId);
      expect((stored.payload.rollResult as { total: number }).total).toBe(
        originalRoll.total,
      );
    });

    it("player rerrola UM dado (resultado igual ao motor TS) e consome a Inspiration", async () => {
      expect(await playerHasInspiration()).toBe(true);
      const { log: updated, consumedCharacterId } = expectOk(
        await reroll(player, ownLogId),
      ) as RerollResult;
      const result = updated.payload.rollResult as RollResult;
      const newDie = result.groups[0]!.rolls[0]!;
      expect(newDie.rerolledCount).toBe(1);
      expect(newDie.value).toBeGreaterThanOrEqual(1);
      expect(newDie.value).toBeLessThanOrEqual(20);

      // Mesmo resultado que o motor TS produziria com esse valor de dado
      const sides = originalRoll.groups[0]!.sides;
      const expected = rerollDie(
        originalRoll,
        0,
        0,
        () => (newDie.value - 0.5) / sides,
      );
      expect(result).toEqual(expected);
      expect(updated.payload.heroicInspirationUsedBy).toBe("Lyra");
      const d20 = updated.payload.d20Test as { succeeded?: boolean };
      expect(d20.succeeded).toBe(
        expected.isCriticalSuccess
          ? true
          : expected.isCriticalFailure
            ? false
            : expected.total >= 15,
      );

      // Inspiration consumida na mesma transação
      expect(consumedCharacterId).toBe(PLAYER_CHAR_ID);
      expect(await playerHasInspiration()).toBe(false);
    });

    it("segunda chamada do jogador na mesma rolagem falha (mesmo com Inspiration)", async () => {
      await setPlayerInspiration(true);
      const err = expectError(await reroll(player, ownLogId));
      expect(err.code).toBe("42501");
      expect(err.message).toContain("inspiration_already_used");
      // Nada foi consumido
      expect(await playerHasInspiration()).toBe(true);
    });

    it("sem Heroic Inspiration o reroll falha e a rolagem não muda", async () => {
      await setPlayerInspiration(false);
      const err = expectError(await reroll(player, ownLogNoInspirationId));
      expect(err.code).toBe("42501");
      expect(err.message).toContain("no_heroic_inspiration");
      const stored = await readLog(ownLogNoInspirationId);
      expect(stored.payload.rollResult).toEqual(originalRoll);
      expect(stored.payload.heroicInspirationUsedBy).toBeUndefined();
    });

    it("player não rerrola rolagem alheia nem a própria rolagem cega", async () => {
      await setPlayerInspiration(true);
      for (const id of [gmLogId, ownBlindId]) {
        const err = expectError(await reroll(player, id));
        expect(err.message).toContain("forbidden");
      }
      expect(await playerHasInspiration()).toBe(true);
    });

    it("gm atualiza log diretamente e rerrola a rolagem cega do jogador (consumindo a Inspiration dele)", async () => {
      expectOk(
        await gm
          .from("roll_logs")
          .update({
            payload: { text: "editado pelo Mestre", rollResult: originalRoll },
          })
          .eq("id", gmLogId),
      );
      expect((await readLog(gmLogId)).payload.text).toBe(
        "editado pelo Mestre",
      );

      const { consumedCharacterId } = expectOk(
        await reroll(gm, ownBlindId),
      ) as RerollResult;
      expect(consumedCharacterId).toBe(PLAYER_CHAR_ID);
      expect(await playerHasInspiration()).toBe(false);
    });

    it("gm pode rerrolar de novo a própria rolagem; índices inválidos são recusados", async () => {
      expectOk(await reroll(gm, gmLogId));
      expectOk(await reroll(gm, gmLogId));
      const err = expectError(await reroll(gm, gmLogId, 5));
      expect(err.message).toContain("invalid_group");
    });
  });

  it("5. upsert_own_initiative ignora p_token_id do jogador", async () => {
    expectOk(
      await gm.rpc("gm_save_encounter", {
        p_campaign_id: campaign.id,
        p_full: encounterFixture(0),
      }),
    );
    expectOk(
      await player.rpc("upsert_own_initiative", {
        p_campaign_id: campaign.id,
        p_character_id: PLAYER_CHAR_ID,
        p_initiative_total: 21,
        p_dex_modifier: 3,
        p_token_id: "tok-ogro",
        p_scene_id: SCENE_ID,
      }),
    );
    const rows = expectOk(
      await gm
        .from("campaign_gm_private")
        .select("encounter_full")
        .eq("campaign_id", campaign.id),
    ) as Array<{ encounter_full: CombatEncounterState }>;
    const combatants = rows[0]!.encounter_full.combatants;
    const hero = combatants.find((c) => c.characterId === PLAYER_CHAR_ID);
    const ogro = combatants.find((c) => c.id === "c-ogro");
    expect(hero?.tokenId).toBe("tok-hero");
    expect(hero?.initiativeTotal).toBe(21);
    // O combatente do ogro não foi sequestrado pelo jogador
    expect(ogro?.characterId).toBeNull();
    expect(ogro?.initiativeTotal).toBe(8);
  });

  it("6. storage vtt-media: upload só com sessão e ninguém sobrescreve", async () => {
    const original = new Uint8Array([82, 73, 70, 70, 1, 1, 1, 1]);
    const replacement = new Uint8Array([82, 73, 70, 70, 9, 9, 9, 9]);
    const webp = (bytes: Uint8Array<ArrayBuffer>) =>
      new Blob([bytes], { type: "image/webp" });

    const anonUpload = await anon.storage
      .from("vtt-media")
      .upload(`tokens/${crypto.randomUUID()}.webp`, webp(original), {
        contentType: "image/webp",
      });
    expect(anonUpload.error).not.toBeNull();

    const path = `tokens/${crypto.randomUUID()}.webp`;
    const authUpload = await player.storage
      .from("vtt-media")
      .upload(path, webp(original), { contentType: "image/webp" });
    expect(authUpload.error).toBeNull();

    // Sobrescrever (upsert ou update) é negado, até para quem enviou
    for (const client of [player, gm]) {
      const upsert = await client.storage
        .from("vtt-media")
        .upload(path, webp(replacement), {
          contentType: "image/webp",
          upsert: true,
        });
      expect(upsert.error).not.toBeNull();
      const update = await client.storage
        .from("vtt-media")
        .update(path, webp(replacement), { contentType: "image/webp" });
      expect(update.error).not.toBeNull();
    }

    const downloaded = await gm.storage.from("vtt-media").download(path);
    expect(downloaded.error).toBeNull();
    expect(new Uint8Array(await downloaded.data!.arrayBuffer())).toEqual(
      original,
    );
  });
});
