import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { advanceCombatTurn, tickConditionsAtTurnStart } from "@/engine/combat";
import { projectEncounterForPlayers } from "@/engine/secrecy";
import type {
  ActiveCondition,
  CombatEncounterState,
  CombatantEntry,
  ConditionKey,
  TokensStateData,
} from "@/types";
import { expectOk, newAnonymousUser } from "./supabaseLocal";

/**
 * Paridade entre o motor TS (src/engine) e as funções SQL equivalentes:
 * - projectEncounterForPlayers  ×  public.project_encounter
 * - tickConditionsAtTurnStart   ×  public.tick_conditions
 * - advanceCombatTurn           ×  public.advance_encounter_turn
 * - e o fluxo completo de public.end_own_turn (jogador encerrando o turno).
 */

let client: SupabaseClient;

beforeAll(async () => {
  ({ client } = await newAnonymousUser());
});

function combatant(
  id: string,
  extra: Partial<CombatantEntry> = {},
): CombatantEntry {
  return {
    id,
    tokenId: `tok-${id}`,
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

const CONDITIONS: ActiveCondition[] = [
  { key: "Poisoned", remainingRounds: 1 },
  { key: "Prone", remainingRounds: null },
  { key: "Frightened", remainingRounds: 3 },
  { key: "Stunned", remainingRounds: 2 },
];

const ROSTER: CombatantEntry[] = [
  combatant("lyra", { characterId: "char-lyra", disposition: "ally" }),
  combatant("goblin", { hiddenFromPlayers: true, conditions: CONDITIONS }),
  combatant("ogro", { conditions: [{ key: "Prone", remainingRounds: 1 }] }),
  combatant("thorin", { characterId: "char-thorin", disposition: "ally" }),
];

function encounter(
  activeTurnIndex: number,
  overrides: Partial<CombatEncounterState> = {},
): CombatEncounterState {
  return {
    active: true,
    sceneId: "scene-x",
    round: 2,
    activeTurnIndex,
    combatants: ROSTER,
    ...overrides,
  };
}

const PROJECTION_CASES: Array<[string, CombatEncounterState, string[]]> = [
  ["turno visível no início", encounter(0), []],
  ["turno de combatente oculto", encounter(1), []],
  ["turno visível depois do oculto", encounter(2), []],
  ["último da lista", encounter(3), []],
  ["token oculto por id", encounter(2), ["tok-ogro"]],
  ["todos ocultos", encounter(0), ["tok-lyra", "tok-ogro", "tok-thorin"]],
  [
    "encontro vazio",
    {
      active: false,
      sceneId: null,
      round: 1,
      activeTurnIndex: 0,
      combatants: [],
    },
    [],
  ],
];

describe("project_encounter × projectEncounterForPlayers", () => {
  it.each(PROJECTION_CASES)("%s", async (_label, state, hiddenIds) => {
    const sql = expectOk(
      await client.rpc("project_encounter", {
        p_full: state,
        p_hidden_token_ids: hiddenIds,
      }),
    );
    expect(sql).toEqual(projectEncounterForPlayers(state, new Set(hiddenIds)));
  });
});

describe("tick_conditions × tickConditionsAtTurnStart", () => {
  it.each([
    ["sem condições", [] as ActiveCondition[]],
    ["mistas", CONDITIONS],
    [
      "todas expiram",
      [
        { key: "Blinded", remainingRounds: 1 },
        { key: "Deafened", remainingRounds: 0 },
      ] satisfies ActiveCondition[],
    ],
  ])("%s", async (_label, conditions) => {
    const sql = expectOk(
      await client.rpc("tick_conditions", { p_conditions: conditions }),
    ) as { remaining: ActiveCondition[]; expired: ConditionKey[] };
    expect(sql).toEqual(tickConditionsAtTurnStart(conditions));
  });
});

describe("advance_encounter_turn × advanceCombatTurn", () => {
  it.each([
    ["avança índice na mesma rodada", encounter(0)],
    ["entra no turno do oculto e reduz as condições dele", encounter(0)],
    ["sai do oculto para o próximo", encounter(1)],
    ["reduz condição que expira no ogro", encounter(1)],
    ["vira a rodada ao passar do último", encounter(3)],
    ["encontro inativo não muda", encounter(2, { active: false })],
    [
      "lista vazia não muda",
      {
        active: true,
        sceneId: null,
        round: 1,
        activeTurnIndex: 0,
        combatants: [],
      },
    ],
  ] as Array<[string, CombatEncounterState]>)("%s", async (_label, state) => {
    const sql = expectOk(
      await client.rpc("advance_encounter_turn", { p_state: state }),
    );
    expect(sql).toEqual(advanceCombatTurn(state));
  });
});

describe("end_own_turn (fluxo completo) × advanceCombatTurn", () => {
  let gm: SupabaseClient;
  let player: SupabaseClient;
  let campaignId: string;
  let playerCharId: string;
  let otherCharId: string;
  const sceneId = crypto.randomUUID();

  function fullEncounter(
    activeTurnIndex: number,
    round = 2,
  ): CombatEncounterState {
    return {
      active: true,
      sceneId,
      round,
      activeTurnIndex,
      combatants: [
        combatant("lyra", {
          tokenId: "tok-lyra",
          characterId: playerCharId,
          disposition: "ally",
        }),
        combatant("goblin", {
          tokenId: "tok-goblin",
          hiddenFromPlayers: true,
          conditions: CONDITIONS,
        }),
        combatant("thorin", {
          tokenId: "tok-thorin",
          characterId: otherCharId,
          disposition: "ally",
          conditions: [{ key: "Prone", remainingRounds: 1 }],
        }),
        combatant("lyra-2", {
          tokenId: null,
          characterId: playerCharId,
          disposition: "ally",
        }),
      ],
    };
  }

  async function gmFull(): Promise<CombatEncounterState> {
    const rows = expectOk(
      await gm
        .from("campaign_gm_private")
        .select("encounter_full")
        .eq("campaign_id", campaignId),
    ) as Array<{ encounter_full: CombatEncounterState }>;
    return rows[0]!.encounter_full;
  }

  beforeAll(async () => {
    ({ client: gm } = await newAnonymousUser());
    ({ client: player } = await newAnonymousUser());
    const created = expectOk(
      await gm.rpc("create_campaign", {
        p_name: "Paridade",
        p_default_unit: "ft",
        p_display_name: "Mestre",
        p_color: "#f59e0b",
      }),
    ) as { campaign: { id: string; invite_code: string } };
    campaignId = created.campaign.id;
    const joined = expectOk(
      await player.rpc("join_campaign", {
        p_invite_code: created.campaign.invite_code,
        p_display_name: "Lyra",
        p_color: "#10b981",
      }),
    ) as { member: { id: string } };

    playerCharId = crypto.randomUUID();
    otherCharId = crypto.randomUUID();
    expectOk(
      await player.from("characters").insert({
        id: playerCharId,
        campaign_id: campaignId,
        owner_member_id: joined.member.id,
        name: "Lyra",
        sheet_data: { name: "Lyra", actionEconomy: { actionUsed: true } },
      }),
    );
    expectOk(
      await gm.from("characters").insert({
        id: otherCharId,
        campaign_id: campaignId,
        owner_member_id: null,
        name: "Thorin",
        sheet_data: {
          name: "Thorin",
          actionEconomy: { actionUsed: true, bonusActionUsed: true },
        },
      }),
    );
    const tokens: TokensStateData = {
      tokens: [
        {
          id: "tok-lyra",
          name: "Lyra",
          position: { xFeet: 0, yFeet: 0 },
          sizeFeet: 5,
          hpCurrent: 9,
          hpMax: 9,
          hpTemp: 0,
          exhaustion: 0,
          heroicInspiration: false,
          disposition: "ally",
          color: "#10b981",
          characterId: playerCharId,
        },
        {
          id: "tok-goblin",
          name: "Goblin",
          position: { xFeet: 5, yFeet: 0 },
          sizeFeet: 5,
          hpCurrent: 7,
          hpMax: 7,
          hpTemp: 0,
          exhaustion: 0,
          heroicInspiration: false,
          disposition: "hostile",
          color: "#ef4444",
          hiddenFromPlayers: true,
          conditions: CONDITIONS,
        },
        {
          id: "tok-thorin",
          name: "Thorin",
          position: { xFeet: 10, yFeet: 0 },
          sizeFeet: 5,
          hpCurrent: 12,
          hpMax: 12,
          hpTemp: 0,
          exhaustion: 0,
          heroicInspiration: false,
          disposition: "ally",
          color: "#f59e0b",
          characterId: otherCharId,
          conditions: [{ key: "Prone", remainingRounds: 1 }],
        },
      ],
      templates: [],
    };
    expectOk(
      await gm.rpc("gm_save_scene", {
        p_scene: {
          id: sceneId,
          campaignId,
          name: "Arena",
          mapImageUrl: null,
          gridSizePx: 52,
          gridOffsetX: 0,
          gridOffsetY: 0,
          fogState: { enabled: false, revealedCells: [] },
          tokensState: tokens,
        },
      }),
    );
    // O jogador só lê a cena ativa
    expectOk(
      await gm
        .from("campaigns")
        .update({ active_scene_id: sceneId })
        .eq("id", campaignId),
    );
  });

  it("jogador entra no turno do oculto: índice/rodada iguais ao TS, condições do oculto reduzidas, projeção esconde", async () => {
    const start = fullEncounter(0);
    expectOk(
      await gm.rpc("gm_save_encounter", {
        p_campaign_id: campaignId,
        p_full: start,
      }),
    );

    const result = expectOk(
      await player.rpc("end_own_turn", { p_campaign_id: campaignId }),
    ) as {
      encounter: CombatEncounterState;
      activeCombatant: CombatantEntry | null;
      expiredConditions: ConditionKey[];
    };

    const expected = advanceCombatTurn(start);
    // Encontro completo (lado do Mestre) idêntico ao motor TS
    expect(await gmFull()).toEqual(expected.state);
    expect(expected.state.activeTurnIndex).toBe(1);
    expect(expected.expiredConditions).toEqual(["Poisoned"]);

    // Jogador recebe a projeção: turno oculto, sem vazar combatente nem condições
    expect(result.encounter).toEqual(
      projectEncounterForPlayers(expected.state),
    );
    expect(result.encounter.activeTurnIndex).toBe(-1);
    expect(result.encounter.hiddenTurnActive).toBe(true);
    expect(result.activeCombatant).toBeNull();
    expect(result.expiredConditions).toEqual([]);

    // Condições expiradas sincronizadas no token oculto (camada do Mestre)
    const layers = expectOk(
      await gm
        .from("scene_gm_layers")
        .select("hidden_tokens")
        .eq("scene_id", sceneId),
    ) as Array<{
      hidden_tokens: Array<{ id: string; conditions: ActiveCondition[] }>;
    }>;
    expect(layers[0]?.hidden_tokens[0]?.conditions).toEqual(
      expected.activeCombatant?.conditions,
    );
  });

  it("jogador não encerra o turno do oculto nem de outro personagem", async () => {
    expectOk(
      await gm.rpc("gm_save_encounter", {
        p_campaign_id: campaignId,
        p_full: fullEncounter(1),
      }),
    );
    const hidden = await player.rpc("end_own_turn", {
      p_campaign_id: campaignId,
    });
    expect(hidden.error?.message).toContain("forbidden");

    expectOk(
      await gm.rpc("gm_save_encounter", {
        p_campaign_id: campaignId,
        p_full: fullEncounter(2),
      }),
    );
    const other = await player.rpc("end_own_turn", {
      p_campaign_id: campaignId,
    });
    expect(other.error?.message).toContain("forbidden");
  });

  it("virada de rodada a partir do último combatente; renova a Economia de Ação de quem assume", async () => {
    const start = fullEncounter(3, 4);
    expectOk(
      await gm.rpc("gm_save_encounter", {
        p_campaign_id: campaignId,
        p_full: start,
      }),
    );

    const result = expectOk(
      await player.rpc("end_own_turn", { p_campaign_id: campaignId }),
    ) as {
      encounter: CombatEncounterState;
      activeCombatant: CombatantEntry | null;
    };

    const expected = advanceCombatTurn(start);
    expect(await gmFull()).toEqual(expected.state);
    expect(expected.state.round).toBe(5);
    expect(expected.state.activeTurnIndex).toBe(0);
    expect(result.encounter).toEqual(
      projectEncounterForPlayers(expected.state),
    );
    expect(result.activeCombatant).toEqual(expected.activeCombatant);

    const chars = expectOk(
      await gm.from("characters").select("sheet_data").eq("id", playerCharId),
    ) as Array<{ sheet_data: { actionEconomy: Record<string, boolean> } }>;
    expect(chars[0]?.sheet_data.actionEconomy).toEqual({
      actionUsed: false,
      bonusActionUsed: false,
      reactionUsed: false,
      nickUsed: false,
    });
  });

  it("condição visível que expira: devolvida ao jogador e sincronizada no token", async () => {
    // Turno do gm-controlado "goblin" → próximo é Thorin (visível, prone 1 rodada).
    // Executado pelo Mestre (end_own_turn aceita gm) para cobrir o caminho completo.
    const start = fullEncounter(1);
    expectOk(
      await gm.rpc("gm_save_encounter", {
        p_campaign_id: campaignId,
        p_full: start,
      }),
    );
    const result = expectOk(
      await gm.rpc("end_own_turn", { p_campaign_id: campaignId }),
    ) as { encounter: CombatEncounterState; expiredConditions: ConditionKey[] };

    const expected = advanceCombatTurn(start);
    expect(result.encounter).toEqual(expected.state);
    expect(result.expiredConditions).toEqual(["Prone"]);

    const rows = expectOk(
      await player.from("scenes").select("tokens_state").eq("id", sceneId),
    ) as Array<{ tokens_state: TokensStateData }>;
    const thorin = rows[0]?.tokens_state.tokens.find(
      (t) => t.id === "tok-thorin",
    );
    expect(thorin?.conditions).toEqual([]);
  });
});
