import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  CampaignCharacter,
  CombatEncounterState,
  MemberRole,
  SceneToken,
  TacticalScene,
} from "@/types";

/**
 * Checagens de papel nas stores no modo Supabase. A camada `@/lib/supabase`
 * é substituída por mocks para verificar QUAL caminho de escrita cada papel
 * usa (RPC de jogador × gravação do Mestre) e que ações negadas não chegam
 * ao servidor.
 */

const remote = vi.hoisted(() => {
  const ok = <T>(data: T) => Promise.resolve({ ok: true as const, data });
  return {
    saveGmSceneRemote: vi.fn(() => ok(null)),
    setTokenHiddenRemote: vi.fn(() => ok(null)),
    playerSceneOpRemote: vi.fn(() =>
      ok({ tokensState: { tokens: [] }, templateId: null }),
    ),
    rerollDieWithInspirationRemote: vi.fn(() =>
      Promise.resolve({ ok: false as const, error: "x", code: null }),
    ),
    saveGmEncounterRemote: vi.fn(() => ok(null)),
    upsertOwnInitiativeRemote: vi.fn(() =>
      ok({
        active: true,
        sceneId: "scene-1",
        round: 1,
        activeTurnIndex: 0,
        combatants: [],
      }),
    ),
    endOwnTurnRemote: vi.fn(() =>
      ok({
        encounter: {
          active: true,
          sceneId: "scene-1",
          round: 1,
          activeTurnIndex: 1,
          combatants: [],
        },
        activeCombatant: null,
        expiredConditions: [],
      }),
    ),
    updateCharacterInSupabase: vi.fn(() => Promise.resolve()),
    insertCharacterToSupabase: vi.fn(() => Promise.resolve()),
    deleteCharacterFromSupabase: vi.fn(() => Promise.resolve()),
    setMemberRoleRemote: vi.fn(() =>
      ok({
        id: "m-other",
        campaignId: "camp-1",
        userId: "u-other",
        displayName: "Thorin",
        role: "gm",
        color: "#10b981",
      }),
    ),
    fetchCampaignMembersRemote: vi.fn(() => ok([])),
    setCharacterOwnerRemote: vi.fn((characterId: string, memberId: string | null) =>
      ok({
        id: characterId,
        campaignId: "camp-1",
        ownerMemberId: memberId,
        updatedAt: "2026-11-29T01:00:00.000Z",
      }),
    ),
    insertRollLogToSupabase: vi.fn(() => ok(null)),
    updateCampaignActiveSceneInSupabase: vi.fn(() => Promise.resolve()),
    deleteSceneFromSupabase: vi.fn(() => Promise.resolve()),
    fetchSceneRemote: vi.fn(() => Promise.resolve(null)),
  };
});

vi.mock("@/lib/supabase", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...original,
    ...remote,
    getRuntimeMode: () => "supabase" as const,
  };
});

const { useCharacterStore } = await import("./useCharacterStore");
const { useCombatStore } = await import("./useCombatStore");
const { useRoomStore } = await import("./useRoomStore");
const { useSceneStore } = await import("./useSceneStore");
const { createBlankCharacterSheet, GM_ONLY_DENIED_MESSAGE, rollDice } =
  await import("@/engine");

const CAMPAIGN_ID = "camp-1";
const SCENE_ID = "scene-1";

function character(id: string, owner: string | null): CampaignCharacter {
  return {
    id,
    campaignId: CAMPAIGN_ID,
    ownerMemberId: owner,
    sheet: {
      ...createBlankCharacterSheet({ name: id }),
      hpCurrent: 20,
      hpMax: 20,
    },
    updatedAt: "2026-11-29T00:00:00.000Z",
  };
}

function token(id: string, extra: Partial<SceneToken> = {}): SceneToken {
  return {
    id,
    name: id,
    position: { xFeet: 10, yFeet: 10 },
    sizeFeet: 5,
    hpCurrent: 15,
    hpMax: 15,
    hpTemp: 0,
    exhaustion: 0,
    heroicInspiration: false,
    disposition: "hostile",
    color: "#ef4444",
    ...extra,
  };
}

function scene(): TacticalScene {
  return {
    id: SCENE_ID,
    campaignId: CAMPAIGN_ID,
    name: "Cripta",
    mapImageUrl: null,
    gridSizePx: 52,
    gridOffsetX: 0,
    gridOffsetY: 0,
    fogState: { enabled: false, revealedCells: [] },
    tokensState: {
      tokens: [
        token("tok-lyra", {
          characterId: "char-lyra",
          ownerMemberId: "m-player",
          disposition: "ally",
        }),
        token("tok-thorin", {
          characterId: "char-thorin",
          ownerMemberId: "m-other",
          disposition: "ally",
        }),
        token("tok-ogro"),
        token("tok-goblin", { hiddenFromPlayers: true }),
      ],
      templates: [],
      drawings: [
        {
          id: "draw-player",
          kind: "arrow",
          color: "#f59e0b",
          strokeWidthPx: 3,
          fromFeet: { xFeet: 0, yFeet: 0 },
          toFeet: { xFeet: 10, yFeet: 10 },
          authorMemberId: "m-player",
        },
        {
          id: "draw-gm",
          kind: "text",
          color: "#ece3d0",
          positionFeet: { xFeet: 15, yFeet: 15 },
          text: "Segredo",
          authorMemberId: "m-gm",
        },
      ],
    },
  };
}

function encounter(activeTurnIndex: number): CombatEncounterState {
  const base = {
    disposition: "ally" as const,
    initiativeTotal: 10,
    dexModifier: 0,
    tieBreakerOrder: 0,
    conditions: [],
  };
  return {
    active: true,
    sceneId: SCENE_ID,
    round: 1,
    activeTurnIndex,
    combatants: [
      {
        ...base,
        id: "c-lyra",
        tokenId: "tok-lyra",
        characterId: "char-lyra",
        name: "Lyra",
      },
      {
        ...base,
        id: "c-thorin",
        tokenId: "tok-thorin",
        characterId: "char-thorin",
        name: "Thorin",
      },
      {
        ...base,
        id: "c-ogro",
        tokenId: "tok-ogro",
        characterId: null,
        name: "Ogro",
        disposition: "hostile",
      },
    ],
  };
}

function setup(role: MemberRole, activeTurnIndex = 0) {
  const memberId = role === "gm" ? "m-gm" : "m-player";
  useRoomStore.setState({
    runtimeMode: "supabase",
    membershipStatus: "member",
    campaign: {
      id: CAMPAIGN_ID,
      name: "Teste",
      inviteCode: "ABCDEFGH",
      defaultUnit: "ft",
      activeSceneId: SCENE_ID,
      createdAt: "2026-11-29T00:00:00.000Z",
    },
    self: {
      memberId,
      displayName: role === "gm" ? "Mestre" : "Lyra",
      role,
      color: "#f59e0b",
      lastSeenAt: 0,
    },
    notices: [],
    logs: [],
  });
  useCharacterStore.setState({
    campaignId: CAMPAIGN_ID,
    characters: [
      character("char-lyra", "m-player"),
      character("char-thorin", "m-other"),
    ],
    activeCharacterId: "char-lyra",
  });
  useSceneStore.setState({
    campaignId: CAMPAIGN_ID,
    scenes: [scene()],
    activeSceneId: SCENE_ID,
    viewingSceneId: null,
    ephemeralTokenPositions: {},
    fogUndoStacks: {},
    fogRedoStacks: {},
  });
  useCombatStore.setState({
    campaignId: CAMPAIGN_ID,
    encounter: encounter(activeTurnIndex),
    gmNotes: "segredo",
  });
}

function tokenById(id: string): SceneToken | undefined {
  return useSceneStore
    .getState()
    .scenes[0]?.tokensState.tokens.find((t) => t.id === id);
}

function lastNotice(): string | undefined {
  return useRoomStore.getState().notices.at(-1)?.text;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Supabase · Jogador", () => {
  beforeEach(() => setup("player"));

  it("move o próprio token pela RPC player_scene_op (posição já ajustada à grade)", () => {
    useSceneStore
      .getState()
      .commitTokenMove("tok-lyra", { xFeet: 21, yFeet: 34 });

    expect(remote.playerSceneOpRemote).toHaveBeenCalledWith(SCENE_ID, {
      kind: "move_token",
      tokenId: "tok-lyra",
      xFeet: 20,
      yFeet: 35,
    });
    expect(remote.saveGmSceneRemote).not.toHaveBeenCalled();
    expect(tokenById("tok-lyra")?.position).toEqual({ xFeet: 20, yFeet: 35 });
  });

  it("não move token de inimigo nem de outro jogador", () => {
    useSceneStore
      .getState()
      .commitTokenMove("tok-ogro", { xFeet: 50, yFeet: 50 });
    useSceneStore
      .getState()
      .commitTokenMove("tok-thorin", { xFeet: 50, yFeet: 50 });

    expect(remote.playerSceneOpRemote).not.toHaveBeenCalled();
    expect(tokenById("tok-ogro")?.position).toEqual({ xFeet: 10, yFeet: 10 });
    expect(tokenById("tok-thorin")?.position).toEqual({ xFeet: 10, yFeet: 10 });
    expect(lastNotice()).toBeDefined();
  });

  it("não oculta/mostra tokens", () => {
    useSceneStore.getState().toggleTokenHidden("tok-ogro");

    expect(remote.setTokenHiddenRemote).not.toHaveBeenCalled();
    expect(tokenById("tok-ogro")?.hiddenFromPlayers).toBeUndefined();
    expect(lastNotice()).toBe(GM_ONLY_DENIED_MESSAGE);
  });

  it("não mexe na névoa nem edita a cena diretamente", () => {
    useSceneStore.getState().setFogEnabled(true);
    useSceneStore.getState().coverAllFog();
    useSceneStore.getState().revealAllFog();
    useSceneStore.getState().appendFogOperation({
      id: "op",
      mode: "reveal",
      shape: "rect",
      xFeet: 0,
      yFeet: 0,
      widthFeet: 10,
      heightFeet: 10,
    });
    useSceneStore
      .getState()
      .updateActiveScene((s) => ({ ...s, name: "Hackeada" }));

    const current = useSceneStore.getState().scenes[0]!;
    expect(current.fogState.enabled).toBe(false);
    expect(current.name).toBe("Cripta");
    expect(remote.saveGmSceneRemote).not.toHaveBeenCalled();
    expect(remote.playerSceneOpRemote).not.toHaveBeenCalled();
  });

  it("não aplica dano em inimigos (aplica só no próprio personagem)", () => {
    useCombatStore
      .getState()
      .applyBatchVitalChange(
        ["tok-ogro", "tok-thorin", "tok-lyra"],
        "damage",
        5,
      );

    expect(tokenById("tok-ogro")?.hpCurrent).toBe(15);
    const chars = useCharacterStore.getState().characters;
    expect(chars.find((c) => c.id === "char-thorin")?.sheet.hpCurrent).toBe(20);
    expect(chars.find((c) => c.id === "char-lyra")?.sheet.hpCurrent).toBe(15);
    expect(remote.updateCharacterInSupabase).toHaveBeenCalledTimes(1);
    expect(remote.saveGmSceneRemote).not.toHaveBeenCalled();
    expect(lastNotice()).toMatch(/ignorado/);
  });

  it("não avança o turno de outro personagem", () => {
    setup("player", 1); // turno do Thorin
    useCombatStore.getState().nextTurn();

    expect(remote.endOwnTurnRemote).not.toHaveBeenCalled();
    expect(useCombatStore.getState().encounter.activeTurnIndex).toBe(1);
    expect(lastNotice()).toBe(GM_ONLY_DENIED_MESSAGE);
  });

  it("encerra o próprio turno pela RPC end_own_turn", () => {
    useCombatStore.getState().nextTurn();

    expect(remote.endOwnTurnRemote).toHaveBeenCalledWith(CAMPAIGN_ID);
    expect(remote.saveGmEncounterRemote).not.toHaveBeenCalled();
  });

  it("não volta turno, não inicia/encerra encontro", () => {
    useCombatStore.getState().previousTurn();
    useCombatStore.getState().endEncounter();
    useCombatStore.getState().startEncounterFromActiveScene();

    expect(remote.saveGmEncounterRemote).not.toHaveBeenCalled();
    expect(useCombatStore.getState().encounter.active).toBe(true);
  });

  it("registra iniciativa só do próprio personagem, via RPC", () => {
    const [lyra, thorin] = useCharacterStore.getState().characters;
    useCombatStore.getState().upsertCharacterInitiative({
      character: thorin!,
      initiativeTotal: 25,
      tokenId: "tok-thorin",
    });
    expect(remote.upsertOwnInitiativeRemote).not.toHaveBeenCalled();

    useCombatStore.getState().upsertCharacterInitiative({
      character: lyra!,
      initiativeTotal: 18,
      tokenId: "tok-lyra",
    });
    expect(remote.upsertOwnInitiativeRemote).toHaveBeenCalledWith(
      expect.objectContaining({
        campaignId: CAMPAIGN_ID,
        characterId: "char-lyra",
        initiativeTotal: 18,
        tokenId: "tok-lyra",
      }),
    );
  });

  it("não edita ficha de outro jogador", () => {
    const result = useCharacterStore
      .getState()
      .updateCharacterSheet("char-thorin", (prev) => ({
        ...prev,
        hpCurrent: 1,
      }));

    expect(result).toBeNull();
    expect(remote.updateCharacterInSupabase).not.toHaveBeenCalled();
  });

  it("não acessa notas secretas nem promove membros", async () => {
    useCombatStore.getState().setGmNotes("alterado");
    useCombatStore.getState().openGmScreen();
    const promoted = await useRoomStore
      .getState()
      .setMemberRole("m-player", "gm");

    expect(useCombatStore.getState().gmNotes).toBe("segredo");
    expect(useCombatStore.getState().isGmScreenOpen).toBe(false);
    expect(promoted).toBe(false);
    expect(remote.setMemberRoleRemote).not.toHaveBeenCalled();
  });

  it("não entrega nem toma fichas", async () => {
    const ok = await useCharacterStore
      .getState()
      .setCharacterOwner("char-thorin", "m-player");
    expect(ok).toBe(false);
    expect(remote.setCharacterOwnerRemote).not.toHaveBeenCalled();
    expect(
      useCharacterStore.getState().characters.find((c) => c.id === "char-thorin")
        ?.ownerMemberId,
    ).toBe("m-other");
    expect(lastNotice()).toBe(GM_ONLY_DENIED_MESSAGE);
  });

  it("o seletor de papel do modo demo não funciona no Supabase", () => {
    useRoomStore.getState().setDemoRole("gm");
    expect(useRoomStore.getState().self?.role).toBe("player");
  });

  it("Heroic Inspiration: o reroll é feito pela RPC do servidor, não no cliente", () => {
    const roll = rollDice("1d20 + 5");
    useRoomStore.setState({
      logs: [
        {
          id: "log-1",
          campaignId: CAMPAIGN_ID,
          authorId: "m-player",
          authorName: "Lyra",
          authorRole: "player",
          authorColor: "#10b981",
          visibility: "public",
          kind: "roll",
          payload: { rollResult: roll },
          createdAt: "2026-11-29T00:00:00.000Z",
        },
      ],
    });

    useRoomStore.getState().rerollDieWithInspiration("log-1", 0, 0);

    expect(remote.rerollDieWithInspirationRemote).toHaveBeenCalledWith(
      "log-1",
      0,
      0,
    );
    // O log local só muda quando o servidor responde
    expect(useRoomStore.getState().logs[0]?.payload.rollResult).toBe(roll);
  });

  it("altera elevação apenas do próprio token pela RPC player_scene_op", () => {
    useSceneStore.getState().setTokenElevation("tok-lyra", 20);
    expect(remote.playerSceneOpRemote).toHaveBeenCalledWith(SCENE_ID, {
      kind: "set_token_elevation",
      tokenId: "tok-lyra",
      elevationFeet: 20,
    });
    expect(remote.saveGmSceneRemote).not.toHaveBeenCalled();

    vi.clearAllMocks();
    useSceneStore.getState().setTokenElevation("tok-ogro", 20);
    useSceneStore.getState().setTokenElevation("tok-thorin", 20);
    expect(remote.playerSceneOpRemote).not.toHaveBeenCalled();
    expect(lastNotice()).toBeDefined();
  });

  it("adiciona e remove apenas os próprios desenhos pela RPC player_scene_op", () => {
    useSceneStore.getState().addMapDrawing({
      kind: "arrow",
      color: "#f59e0b",
      strokeWidthPx: 3,
      fromFeet: { xFeet: 5, yFeet: 5 },
      toFeet: { xFeet: 20, yFeet: 5 },
    });
    expect(remote.playerSceneOpRemote).toHaveBeenCalledWith(
      SCENE_ID,
      expect.objectContaining({
        kind: "add_drawing",
        drawing: expect.objectContaining({
          kind: "arrow",
          authorMemberId: "m-player",
        }),
      }),
    );
    expect(remote.saveGmSceneRemote).not.toHaveBeenCalled();

    vi.clearAllMocks();
    useSceneStore.getState().removeMapDrawing("draw-player");
    expect(remote.playerSceneOpRemote).toHaveBeenCalledWith(SCENE_ID, {
      kind: "remove_own_drawing",
      drawingId: "draw-player",
    });

    vi.clearAllMocks();
    useSceneStore.getState().removeMapDrawing("draw-gm");
    useSceneStore.getState().clearMapDrawings();
    expect(remote.playerSceneOpRemote).not.toHaveBeenCalled();
    expect(remote.saveGmSceneRemote).not.toHaveBeenCalled();
    expect(lastNotice()).toBeDefined();
  });

  it("não entra em prévia de cena nem usa undo/redo da névoa", () => {
    const second: TacticalScene = { ...scene(), id: "scene-2", name: "Torre" };
    useSceneStore.setState((state) => ({
      scenes: [...state.scenes, second],
      fogUndoStacks: {
        [SCENE_ID]: [{ enabled: true, revealedCells: [] }],
      },
      fogRedoStacks: {
        [SCENE_ID]: [{ enabled: false, revealedCells: [] }],
      },
    }));

    useSceneStore.getState().previewScene("scene-2");
    useSceneStore.getState().undoFog();
    useSceneStore.getState().redoFog();

    expect(useSceneStore.getState().viewingSceneId).toBeNull();
    expect(remote.saveGmSceneRemote).not.toHaveBeenCalled();
    expect(lastNotice()).toBe(GM_ONLY_DENIED_MESSAGE);
  });
});

describe("Supabase · Mestre", () => {
  beforeEach(() => setup("gm"));

  it("oculta token pela RPC atômica set_token_hidden (sem regravar a cena)", () => {
    useSceneStore.getState().toggleTokenHidden("tok-ogro");

    expect(remote.setTokenHiddenRemote).toHaveBeenCalledWith(
      SCENE_ID,
      "tok-ogro",
      true,
    );
    expect(remote.saveGmSceneRemote).not.toHaveBeenCalled();
    expect(tokenById("tok-ogro")?.hiddenFromPlayers).toBe(true);
  });

  it("move qualquer token gravando a cena do Mestre", () => {
    useSceneStore
      .getState()
      .commitTokenMove("tok-ogro", { xFeet: 40, yFeet: 40 });

    expect(remote.saveGmSceneRemote).toHaveBeenCalledTimes(1);
    expect(remote.playerSceneOpRemote).not.toHaveBeenCalled();
  });

  it("aplica dano em inimigos e avança o turno de qualquer combatente", () => {
    setup("gm", 1);
    useCombatStore.getState().applyBatchVitalChange(["tok-ogro"], "damage", 5);
    useCombatStore.getState().nextTurn();

    expect(tokenById("tok-ogro")?.hpCurrent).toBe(10);
    expect(remote.saveGmEncounterRemote).toHaveBeenCalled();
    expect(remote.endOwnTurnRemote).not.toHaveBeenCalled();
    expect(useCombatStore.getState().encounter.activeTurnIndex).toBe(2);
  });

  it("controla a névoa", () => {
    useSceneStore.getState().setFogEnabled(true);
    expect(useSceneStore.getState().scenes[0]?.fogState.enabled).toBe(true);
    expect(remote.saveGmSceneRemote).toHaveBeenCalled();
  });

  it("ativar cena grava active_scene_id (o jogador só lê a cena ativa)", () => {
    const second: TacticalScene = { ...scene(), id: "scene-2", name: "Torre" };
    useSceneStore.setState((state) => ({ scenes: [...state.scenes, second] }));
    useSceneStore.getState().activateScene("scene-2");

    expect(useSceneStore.getState().activeSceneId).toBe("scene-2");
    return vi.waitFor(() =>
      expect(remote.updateCampaignActiveSceneInSupabase).toHaveBeenCalledWith(
        CAMPAIGN_ID,
        "scene-2",
      ),
    );
  });

  it("entrega a ficha a um jogador e atualiza o dono do token dela", async () => {
    const ok = await useCharacterStore
      .getState()
      .setCharacterOwner("char-thorin", "m-player");

    expect(ok).toBe(true);
    expect(remote.setCharacterOwnerRemote).toHaveBeenCalledWith(
      "char-thorin",
      "m-player",
    );
    expect(
      useCharacterStore.getState().characters.find((c) => c.id === "char-thorin")
        ?.ownerMemberId,
    ).toBe("m-player");
    expect(tokenById("tok-thorin")?.ownerMemberId).toBe("m-player");

    await useCharacterStore.getState().setCharacterOwner("char-thorin", null);
    expect(tokenById("tok-thorin")?.ownerMemberId).toBeNull();
  });

  it("promove um membro a Mestre pela RPC set_member_role", async () => {
    const promoted = await useRoomStore
      .getState()
      .setMemberRole("m-other", "gm");
    expect(promoted).toBe(true);
    expect(remote.setMemberRoleRemote).toHaveBeenCalledWith("m-other", "gm");
  });
});
