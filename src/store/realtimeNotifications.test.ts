import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BLIND_ROLL_MASKED_TEXT, projectLogEntryForViewer } from "@/engine";
import type { RoomTransportConnection, RoomTransportHandlers } from "@/lib/realtime";
import type {
  CampaignCharacter,
  CampaignSummary,
  MemberRole,
  RoomLogEntry,
  TacticalScene,
} from "@/types";

/**
 * Modo Supabase com canais privados: o broadcast só notifica (ids) e quem
 * recebe relê do banco, com debounce por chave. O autor de uma rolagem
 * `blind`/`gm_only` vê o próprio cartão a partir do retorno do insert.
 */

const CAMPAIGN_ID = "camp-1";

const campaign: CampaignSummary = {
  id: CAMPAIGN_ID,
  name: "Teste",
  inviteCode: "ABCDEFGH",
  defaultUnit: "ft",
  activeSceneId: null,
  createdAt: "2026-11-29T00:00:00.000Z",
};

const remote = vi.hoisted(() => ({
  ensureAnonymousSession: vi.fn(),
  getMyMembershipRemote: vi.fn(),
  hydrateCampaignFromSupabase: vi.fn(),
  fetchCampaignMembersRemote: vi.fn(),
  fetchRoomLogRemote: vi.fn(),
  fetchCharacterRemote: vi.fn(),
  fetchSceneRemote: vi.fn(),
  fetchGmEncounterRemote: vi.fn(),
  fetchPlayerEncounterRemote: vi.fn(),
  insertRollLogToSupabase: vi.fn(),
}));

const transportState = vi.hoisted(() => ({
  handlers: null as RoomTransportHandlers | null,
  connection: null as RoomTransportConnection | null,
  connects: 0,
}));

vi.mock("@/lib/supabase", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...original,
    ...remote,
    getRuntimeMode: () => "supabase" as const,
  };
});

vi.mock("@/lib/realtime", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/realtime")>();
  return {
    ...original,
    connectRoomTransport: (
      _campaignId: string,
      _self: unknown,
      handlers: RoomTransportHandlers,
    ) => {
      transportState.handlers = handlers;
      transportState.connects += 1;
      const noop = () => {};
      const connection: RoomTransportConnection = {
        mode: "supabase",
        updateSelfPresence: vi.fn(),
        broadcastLogAppend: vi.fn(),
        broadcastLogUpdate: vi.fn(),
        broadcastCampaignUpdate: noop,
        broadcastMembersChanged: vi.fn(),
        broadcastCharacterUpsert: vi.fn(),
        broadcastCharacterDelete: vi.fn(),
        broadcastTokenDragThrottled: noop,
        broadcastRulerMoveThrottled: noop,
        broadcastMapPing: noop,
        broadcastSceneUpdate: vi.fn(),
        broadcastSceneActivate: noop,
        broadcastSceneDelete: noop,
        broadcastCombatUpdate: noop,
        broadcastHandoutShare: vi.fn(),
        requestRoomSync: noop,
        broadcastStateSnapshot: vi.fn(),
        disconnect: vi.fn(),
      };
      transportState.connection = connection;
      return connection;
    },
  };
});

const { useRoomStore, REFETCH_DEBOUNCE_MS } = await import("./useRoomStore");
const { useCharacterStore } = await import("./useCharacterStore");
const { useSceneStore } = await import("./useSceneStore");
const { useCombatStore } = await import("./useCombatStore");

function membership(role: MemberRole, memberId = role === "gm" ? "m-gm" : "m-lyra") {
  return {
    ok: true as const,
    data: {
      campaign,
      member: {
        id: memberId,
        campaignId: CAMPAIGN_ID,
        userId: "u-1",
        displayName: role === "gm" ? "Mestre" : "Lyra",
        role,
        color: "#10b981",
      },
      created: false,
    },
  };
}

function serverLog(id: string, extra: Partial<RoomLogEntry> = {}): RoomLogEntry {
  return {
    id,
    campaignId: CAMPAIGN_ID,
    authorId: "m-thorin",
    authorName: "Thorin",
    authorRole: "player",
    authorColor: "#10b981",
    visibility: "public",
    kind: "chat",
    payload: { text: "do servidor" },
    createdAt: "2026-11-29T01:00:00.000Z",
    ...extra,
  };
}

function scene(id: string, tokenIds: string[]): TacticalScene {
  return {
    id,
    campaignId: CAMPAIGN_ID,
    name: id,
    mapImageUrl: null,
    gridSizePx: 52,
    gridOffsetX: 0,
    gridOffsetY: 0,
    fogState: { enabled: false, revealedCells: [] },
    tokensState: {
      tokens: tokenIds.map((tid) => ({
        id: tid,
        name: tid,
        position: { xFeet: 0, yFeet: 0 },
        sizeFeet: 5,
        hpCurrent: 1,
        hpMax: 1,
        hpTemp: 0,
        exhaustion: 0,
        heroicInspiration: false,
        disposition: "hostile",
        color: "#ef4444",
        ...(tid.startsWith("tok-oculto") ? { hiddenFromPlayers: true } : {}),
      })),
      templates: [],
    },
  };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) {
    await Promise.resolve();
  }
}

let leave: (() => void) | null = null;

async function join(role: MemberRole): Promise<RoomTransportHandlers> {
  remote.getMyMembershipRemote.mockResolvedValue(membership(role));
  leave = useRoomStore.getState().joinRoom(CAMPAIGN_ID);
  await vi.waitFor(() => {
    if (!transportState.handlers) {
      throw new Error("transporte ainda não conectado");
    }
  });
  return transportState.handlers!;
}

beforeEach(() => {
  vi.clearAllMocks();
  transportState.handlers = null;
  transportState.connection = null;
  transportState.connects = 0;
  remote.ensureAnonymousSession.mockResolvedValue({ ok: true, userId: "u-1" });
  remote.hydrateCampaignFromSupabase.mockResolvedValue(null);
  remote.fetchCampaignMembersRemote.mockResolvedValue({ ok: true, data: [] });
  useRoomStore.setState({ logs: [], notices: [] });
  useCharacterStore.setState({ campaignId: CAMPAIGN_ID, characters: [] });
  useSceneStore.setState({ campaignId: CAMPAIGN_ID, scenes: [], activeSceneId: null });
  useCombatStore.setState({ campaignId: CAMPAIGN_ID });
});

afterEach(() => {
  leave?.();
  leave = null;
  vi.useRealTimers();
});

describe("notificação → releitura do banco", () => {
  it("log:changed relê com debounce por chave e aplica o que o servidor devolve", async () => {
    const handlers = await join("player");
    vi.useFakeTimers();
    remote.fetchRoomLogRemote.mockResolvedValue(serverLog("l1"));

    handlers.onLogChanged?.("l1");
    handlers.onLogChanged?.("l1");
    handlers.onLogChanged?.("l1");
    expect(remote.fetchRoomLogRemote).not.toHaveBeenCalled();
    expect(useRoomStore.getState().logs).toEqual([]);

    await vi.advanceTimersByTimeAsync(REFETCH_DEBOUNCE_MS);
    expect(remote.fetchRoomLogRemote).toHaveBeenCalledTimes(1);
    expect(remote.fetchRoomLogRemote).toHaveBeenCalledWith("l1");
    expect(useRoomStore.getState().logs).toEqual([serverLog("l1")]);
  });

  it("log invisível para quem relê (null) não entra no log", async () => {
    const handlers = await join("player");
    vi.useFakeTimers();
    remote.fetchRoomLogRemote.mockResolvedValue(null);
    handlers.onLogChanged?.("l-secreto");
    await vi.advanceTimersByTimeAsync(REFETCH_DEBOUNCE_MS);
    expect(useRoomStore.getState().logs).toEqual([]);
  });

  it("character:changed relê a ficha; se sumiu do banco, remove", async () => {
    const handlers = await join("player");
    vi.useFakeTimers();
    const ficha: CampaignCharacter = {
      id: "c1",
      campaignId: CAMPAIGN_ID,
      ownerMemberId: null,
      sheet: { name: "Do servidor" } as CampaignCharacter["sheet"],
      updatedAt: "2026-11-29T01:00:00.000Z",
    };
    remote.fetchCharacterRemote.mockResolvedValue({ ok: true, data: ficha });
    handlers.onCharacterChanged?.("c1");
    await vi.advanceTimersByTimeAsync(REFETCH_DEBOUNCE_MS);
    expect(useCharacterStore.getState().characters).toEqual([ficha]);

    remote.fetchCharacterRemote.mockResolvedValue({ ok: true, data: null });
    handlers.onCharacterChanged?.("c1");
    await vi.advanceTimersByTimeAsync(REFETCH_DEBOUNCE_MS);
    expect(useCharacterStore.getState().characters).toEqual([]);
  });

  it("erro de rede ao reler a ficha não a remove", async () => {
    const handlers = await join("player");
    vi.useFakeTimers();
    const ficha: CampaignCharacter = {
      id: "c1",
      campaignId: CAMPAIGN_ID,
      ownerMemberId: null,
      sheet: { name: "Local" } as CampaignCharacter["sheet"],
      updatedAt: "2026-11-29T01:00:00.000Z",
    };
    useCharacterStore.setState({ characters: [ficha] });
    remote.fetchCharacterRemote.mockResolvedValue({
      ok: false,
      error: "Sem conexão com o servidor.",
      code: "network",
    });
    handlers.onCharacterChanged?.("c1");
    await vi.advanceTimersByTimeAsync(REFETCH_DEBOUNCE_MS);
    expect(useCharacterStore.getState().characters).toEqual([ficha]);
  });

  it("scene:changed relê a cena com o papel de quem recebe e substitui a cópia local", async () => {
    const handlers = await join("gm");
    vi.useFakeTimers();
    // Cópia local com um token oculto que outro Mestre apagou no banco.
    useSceneStore.setState({
      scenes: [scene("s1", ["tok-a", "tok-oculto-apagado"])],
      activeSceneId: "s1",
    });
    remote.fetchSceneRemote.mockResolvedValue(scene("s1", ["tok-a"]));

    handlers.onSceneChanged?.("s1");
    handlers.onSceneChanged?.("s1");
    await vi.advanceTimersByTimeAsync(REFETCH_DEBOUNCE_MS);
    expect(remote.fetchSceneRemote).toHaveBeenCalledTimes(1);
    expect(remote.fetchSceneRemote).toHaveBeenCalledWith("s1", "gm");
    expect(
      useSceneStore.getState().scenes[0]?.tokensState.tokens.map((t) => t.id),
    ).toEqual(["tok-a"]);
  });

  it("encounter:changed: o Mestre relê campaign_gm_private e o jogador encounter_state", async () => {
    const encounter = {
      active: true,
      sceneId: null,
      round: 2,
      activeTurnIndex: 0,
      combatants: [],
    };
    remote.fetchGmEncounterRemote.mockResolvedValue(encounter);
    remote.fetchPlayerEncounterRemote.mockResolvedValue(encounter);

    const asPlayer = await join("player");
    vi.useFakeTimers();
    asPlayer.onEncounterChanged?.();
    await vi.advanceTimersByTimeAsync(REFETCH_DEBOUNCE_MS);
    expect(remote.fetchPlayerEncounterRemote).toHaveBeenCalledWith(CAMPAIGN_ID);
    expect(remote.fetchGmEncounterRemote).not.toHaveBeenCalled();
    expect(useCombatStore.getState().encounter.round).toBe(2);
  });

  it("o Mestre responde ao pedido de sincronização só com o handout", async () => {
    const handlers = await join("gm");
    const handout = {
      id: "h1",
      title: "Mapa",
      content: "...",
      imageUrl: null,
      sharedAt: "2026-11-29T01:00:00.000Z",
      sharedBy: "Mestre",
    };
    useCombatStore.setState({ activeSharedHandout: handout });
    handlers.onSyncRequested?.("m-lyra");
    expect(transportState.connection?.broadcastHandoutShare).toHaveBeenCalledWith(handout);
    expect(transportState.connection?.broadcastStateSnapshot).not.toHaveBeenCalled();
  });

  it("members:changed com papel novo reassina os canais com o papel novo", async () => {
    const handlers = await join("gm");
    expect(transportState.connects).toBe(1);
    const first = transportState.connection!;
    // O mesmo membro foi rebaixado por outro Mestre.
    remote.getMyMembershipRemote.mockResolvedValue(membership("player", "m-gm"));
    handlers.onMembersChanged?.();
    await vi.waitFor(() => expect(transportState.connects).toBe(2));
    expect(first.disconnect).toHaveBeenCalled();
    expect(useRoomStore.getState().self?.role).toBe("player");
  });
});

describe("rolagem blind/gm_only de jogador (acréscimo 1)", () => {
  it.each([
    ["blind", "blind_masked"],
    ["gm_only", "full"],
  ] as const)(
    "%s: o cartão do autor aparece a partir do retorno do insert, depois notifica",
    async (visibility, expectedView) => {
      await join("player");
      let resolveInsert: (value: { ok: true; data: null }) => void = () => {};
      remote.insertRollLogToSupabase.mockReturnValue(
        new Promise((resolve) => {
          resolveInsert = resolve;
        }),
      );

      const entry = useRoomStore.getState().sendRoll({
        expression: "1d20+5",
        visibility,
        flavor: "Furtividade",
      });
      expect(entry).not.toBeNull();
      expect(useRoomStore.getState().logs).toEqual([]);
      expect(transportState.connection?.broadcastLogAppend).not.toHaveBeenCalled();

      resolveInsert({ ok: true, data: null });
      await flush();

      const logs = useRoomStore.getState().logs;
      expect(logs.map((l) => l.id)).toEqual([entry!.id]);
      const view = projectLogEntryForViewer(logs[0]!, {
        memberId: "m-lyra",
        role: "player",
      });
      expect(view.viewType).toBe(expectedView);
      if (view.viewType === "blind_masked") {
        expect(view.maskedText).toBe(BLIND_ROLL_MASKED_TEXT);
      }
      expect(transportState.connection?.broadcastLogAppend).toHaveBeenCalledWith(entry);
    },
  );

  it("insert recusado: nenhum cartão, nenhuma notificação e um aviso", async () => {
    await join("player");
    remote.insertRollLogToSupabase.mockResolvedValue({
      ok: false,
      error: "Sem conexão com o servidor.",
      code: "network",
    });
    useRoomStore.getState().sendRoll({ expression: "1d20", visibility: "blind" });
    await flush();
    expect(useRoomStore.getState().logs).toEqual([]);
    expect(transportState.connection?.broadcastLogAppend).not.toHaveBeenCalled();
    expect(useRoomStore.getState().notices.map((n) => n.text)).toContain(
      "Sem conexão com o servidor.",
    );
  });
});
