import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CampaignMemberSummary, RoomParticipant } from "@/types";

/**
 * Lista de membros ao vivo (modo Supabase): a presença do Realtime só dispara
 * a releitura de `campaign_members`; a lista em si vem do banco.
 */

const remote = vi.hoisted(() => ({
  fetchCampaignMembersRemote: vi.fn(),
}));

vi.mock("@/lib/supabase", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/supabase")>();
  return {
    ...original,
    ...remote,
    getRuntimeMode: () => "supabase" as const,
  };
});

const { useRoomStore, MEMBERS_REFRESH_DEBOUNCE_MS, resetMembersRefreshState } =
  await import("./useRoomStore");

const CAMPAIGN_ID = "camp-1";

function member(
  id: string,
  role: "gm" | "player",
  displayName = id,
): CampaignMemberSummary {
  return {
    id,
    campaignId: CAMPAIGN_ID,
    userId: `u-${id}`,
    displayName,
    role,
    color: "#10b981",
  };
}

function participant(memberId: string, role: "gm" | "player"): RoomParticipant {
  return {
    memberId,
    displayName: memberId,
    role,
    color: "#10b981",
    lastSeenAt: Date.now(),
  };
}

const GM = member("m-gm", "gm", "Mestre");
const LYRA = member("m-lyra", "player", "Lyra");
const THORIN = member("m-thorin", "player", "Thorin");

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  resetMembersRefreshState();
  useRoomStore.setState({
    runtimeMode: "supabase",
    membershipStatus: "member",
    campaign: {
      id: CAMPAIGN_ID,
      name: "Teste",
      inviteCode: "ABCDEFGH",
      defaultUnit: "ft",
      activeSceneId: null,
      createdAt: "2026-11-29T00:00:00.000Z",
    },
    self: participant("m-gm", "gm"),
    members: [GM, LYRA],
    participants: [participant("m-gm", "gm"), participant("m-lyra", "player")],
  });
  remote.fetchCampaignMembersRemote.mockResolvedValue({
    ok: true,
    data: [GM, LYRA, THORIN],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("membros ao vivo pela presença", () => {
  it("presença com memberId novo → busca os membros uma vez (debounce)", async () => {
    const withThorin = [
      participant("m-gm", "gm"),
      participant("m-lyra", "player"),
      participant("m-thorin", "player"),
    ];
    // Presença chega em rajada
    useRoomStore.getState().syncParticipants(withThorin);
    useRoomStore.getState().syncParticipants(withThorin);
    useRoomStore.getState().syncParticipants([...withThorin].reverse());

    expect(useRoomStore.getState().participants).toHaveLength(3);
    expect(remote.fetchCampaignMembersRemote).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(MEMBERS_REFRESH_DEBOUNCE_MS);

    expect(remote.fetchCampaignMembersRemote).toHaveBeenCalledTimes(1);
    expect(remote.fetchCampaignMembersRemote).toHaveBeenCalledWith(CAMPAIGN_ID);
    expect(useRoomStore.getState().members.map((m) => m.id)).toEqual([
      "m-gm",
      "m-lyra",
      "m-thorin",
    ]);
  });

  it("presença só com membros conhecidos e papéis iguais → não busca", async () => {
    useRoomStore
      .getState()
      .syncParticipants([participant("m-gm", "gm"), participant("m-lyra", "player")]);

    await vi.advanceTimersByTimeAsync(MEMBERS_REFRESH_DEBOUNCE_MS * 2);
    expect(remote.fetchCampaignMembersRemote).not.toHaveBeenCalled();
  });

  it("papel novo na presença (set_member_role) → relê e mostra o papel do banco", async () => {
    remote.fetchCampaignMembersRemote.mockResolvedValue({
      ok: true,
      data: [GM, { ...LYRA, role: "gm" }],
    });
    useRoomStore
      .getState()
      .syncParticipants([participant("m-gm", "gm"), participant("m-lyra", "gm")]);

    await vi.advanceTimersByTimeAsync(MEMBERS_REFRESH_DEBOUNCE_MS);

    expect(remote.fetchCampaignMembersRemote).toHaveBeenCalledTimes(1);
    expect(
      useRoomStore.getState().members.find((m) => m.id === "m-lyra")?.role,
    ).toBe("gm");
  });

  it("papel anunciado que o banco não confirma não gera buscas repetidas", async () => {
    // O banco continua dizendo que Lyra é jogadora
    remote.fetchCampaignMembersRemote.mockResolvedValue({
      ok: true,
      data: [GM, LYRA],
    });
    const spoofed = [participant("m-gm", "gm"), participant("m-lyra", "gm")];

    useRoomStore.getState().syncParticipants(spoofed);
    await vi.advanceTimersByTimeAsync(MEMBERS_REFRESH_DEBOUNCE_MS);
    useRoomStore.getState().syncParticipants(spoofed);
    await vi.advanceTimersByTimeAsync(MEMBERS_REFRESH_DEBOUNCE_MS);

    expect(remote.fetchCampaignMembersRemote).toHaveBeenCalledTimes(1);
    expect(
      useRoomStore.getState().members.find((m) => m.id === "m-lyra")?.role,
    ).toBe("player");
  });

  it("modo demo local não busca membros", async () => {
    useRoomStore.setState({ runtimeMode: "local-demo" });
    useRoomStore
      .getState()
      .syncParticipants([participant("m-novo", "player")]);

    await vi.advanceTimersByTimeAsync(MEMBERS_REFRESH_DEBOUNCE_MS * 2);
    expect(remote.fetchCampaignMembersRemote).not.toHaveBeenCalled();
  });
});
