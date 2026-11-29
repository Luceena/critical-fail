import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RoomTransportConnection, RoomTransportHandlers } from "@/lib/realtime";
import type { CampaignSummary, MemberRole } from "@/types";

/**
 * Conta e membros no modo Supabase: sair da conta limpa o cache local e as
 * stores; o Mestre remove membros e troca o código; o removido se desconecta.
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
  removeMemberRemote: vi.fn(),
  leaveCampaignRemote: vi.fn(),
  regenerateInviteCodeRemote: vi.fn(),
  signOutAccount: vi.fn(),
  getAccountInfo: vi.fn(),
}));

const transportState = vi.hoisted(() => ({
  handlers: null as RoomTransportHandlers | null,
  connection: null as RoomTransportConnection | null,
}));

vi.mock("@/lib/supabase", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...original,
    ...remote,
    getRuntimeMode: () => "supabase" as const,
    getSupabaseBrowserClient: () => null,
  };
});

vi.mock("@/lib/realtime", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/realtime")>();
  return {
    ...original,
    connectRoomTransport: (_c: string, _s: unknown, handlers: RoomTransportHandlers) => {
      transportState.handlers = handlers;
      const noop = () => {};
      const connection: RoomTransportConnection = {
        mode: "supabase",
        updateSelfPresence: noop,
        broadcastLogAppend: noop,
        broadcastLogUpdate: noop,
        broadcastCampaignUpdate: noop,
        broadcastMembersChanged: vi.fn(),
        broadcastCharacterUpsert: noop,
        broadcastCharacterDelete: noop,
        broadcastTokenDragThrottled: noop,
        broadcastRulerMoveThrottled: noop,
        broadcastMapPing: noop,
        broadcastSceneUpdate: noop,
        broadcastSceneActivate: noop,
        broadcastSceneDelete: noop,
        broadcastCombatUpdate: noop,
        broadcastHandoutShare: noop,
        requestRoomSync: noop,
        broadcastStateSnapshot: noop,
        disconnect: vi.fn(),
      };
      transportState.connection = connection;
      return connection;
    },
  };
});

vi.mock("@/lib/media", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/media")>();
  return { ...original, clearLocalMediaCache: vi.fn(() => Promise.resolve()) };
});

const { useRoomStore } = await import("./useRoomStore");
const { useCharacterStore } = await import("./useCharacterStore");
const { useAccountStore } = await import("./useAccountStore");

class MemoryStorage implements Storage {
  private readonly data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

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
  remote.ensureAnonymousSession.mockResolvedValue({ ok: true, userId: "u-1" });
  remote.hydrateCampaignFromSupabase.mockResolvedValue(null);
  remote.fetchCampaignMembersRemote.mockResolvedValue({ ok: true, data: [] });
  remote.signOutAccount.mockResolvedValue(undefined);
  useRoomStore.setState({ notices: [] });
});

afterEach(() => {
  leave?.();
  leave = null;
  vi.unstubAllGlobals();
});

describe("sair da conta", () => {
  it("apaga o cache de campanha do navegador, preserva a unidade e zera as stores", async () => {
    const local = new MemoryStorage();
    const session = new MemoryStorage();
    local.setItem("tabletop-vtt:campaigns", "[]");
    local.setItem("tabletop-vtt:scenes:camp-1", "[]");
    local.setItem("tabletop-vtt:characters:camp-1", "[]");
    local.setItem("tabletop-vtt:logs:camp-1", "[]");
    local.setItem("tabletop-vtt:encounter:camp-1", "{}");
    local.setItem("tabletop-vtt-preferences", '{"state":{"distanceUnit":"m"}}');
    session.setItem("tabletop-vtt:tab-member:camp-1", "{}");
    vi.stubGlobal("window", { localStorage: local, sessionStorage: session });

    await join("gm");
    useCharacterStore.setState({
      campaignId: CAMPAIGN_ID,
      characters: [
        {
          id: "c1",
          campaignId: CAMPAIGN_ID,
          ownerMemberId: null,
          sheet: { name: "Lyra" } as never,
          updatedAt: "2026-11-29T00:00:00.000Z",
        },
      ],
    });

    await useAccountStore.getState().signOut();

    expect(remote.signOutAccount).toHaveBeenCalledTimes(1);
    expect(transportState.connection?.disconnect).toHaveBeenCalled();
    expect(local.length).toBe(1);
    expect(local.getItem("tabletop-vtt-preferences")).toContain('"m"');
    expect(session.length).toBe(0);
    expect(useCharacterStore.getState().characters).toEqual([]);
    expect(useRoomStore.getState().campaign).toBeNull();
    expect(useRoomStore.getState().self).toBeNull();
    expect(useAccountStore.getState()).toMatchObject({
      status: "signed_out",
      email: null,
      userId: null,
    });
  });
});

describe("membros", () => {
  it("o Mestre remove um membro, relê a lista e avisa os pares", async () => {
    await join("gm");
    remote.removeMemberRemote.mockResolvedValue({ ok: true, data: null });
    expect(await useRoomStore.getState().removeMember("m-lyra")).toBe(true);
    expect(remote.removeMemberRemote).toHaveBeenCalledWith("m-lyra");
    expect(remote.fetchCampaignMembersRemote).toHaveBeenCalled();
    expect(transportState.connection?.broadcastMembersChanged).toHaveBeenCalled();
  });

  it("jogador não chega ao servidor ao tentar remover", async () => {
    await join("player");
    expect(await useRoomStore.getState().removeMember("m-gm")).toBe(false);
    expect(remote.removeMemberRemote).not.toHaveBeenCalled();
  });

  it("o último Mestre recebe a mensagem do servidor", async () => {
    await join("gm");
    remote.leaveCampaignRemote.mockResolvedValue({
      ok: false,
      error: "A mesa precisa de pelo menos um Mestre.",
      code: "last_gm",
    });
    expect(await useRoomStore.getState().leaveCampaign()).toBe(false);
    expect(useRoomStore.getState().notices.map((n) => n.text)).toContain(
      "A mesa precisa de pelo menos um Mestre.",
    );
    expect(transportState.connection?.disconnect).not.toHaveBeenCalled();
  });

  it("sair da mesa avisa os pares e desconecta", async () => {
    await join("player");
    remote.leaveCampaignRemote.mockResolvedValue({ ok: true, data: null });
    expect(await useRoomStore.getState().leaveCampaign()).toBe(true);
    expect(transportState.connection?.broadcastMembersChanged).toHaveBeenCalled();
    expect(transportState.connection?.disconnect).toHaveBeenCalled();
    expect(useRoomStore.getState().membershipStatus).toBe("not_member");
  });

  it("o removido, ao receber members:changed, desconecta e vê o aviso", async () => {
    const handlers = await join("player");
    remote.getMyMembershipRemote.mockResolvedValue({ ok: true, data: null });
    handlers.onMembersChanged?.();
    await vi.waitFor(() =>
      expect(useRoomStore.getState().membershipStatus).toBe("not_member"),
    );
    expect(transportState.connection?.disconnect).toHaveBeenCalled();
    expect(useRoomStore.getState().membershipError).toBe("Você foi removido desta mesa.");
  });

  it("o Mestre gera um novo código e a sala passa a mostrá-lo", async () => {
    await join("gm");
    remote.regenerateInviteCodeRemote.mockResolvedValue({ ok: true, data: "NOVO2345" });
    expect(await useRoomStore.getState().regenerateInviteCode()).toBe("NOVO2345");
    expect(useRoomStore.getState().campaign?.inviteCode).toBe("NOVO2345");
  });
});
