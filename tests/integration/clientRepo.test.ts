import { beforeAll, describe, expect, it, vi } from "vitest";
import { getLocalSupabase, newAnonymousUser } from "./supabaseLocal";

/**
 * Caminho do cliente (src/lib/supabase) contra o Supabase local, como o
 * navegador do Mestre usa: sessão anônima → create_campaign → vínculo →
 * hidratação (semeia cenas/fichas demo) → tokens ocultos na camada do Mestre.
 */

type SupabaseLib = typeof import("@/lib/supabase");
let lib: SupabaseLib;

beforeAll(async () => {
  const { url, anonKey } = getLocalSupabase();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", anonKey);
  lib = await import("@/lib/supabase");
});

describe("repositório do cliente (Mestre)", () => {
  it("cria campanha, confirma o papel e hidrata com segredos só na camada do Mestre", async () => {
    expect(lib.getRuntimeMode()).toBe("supabase");

    const session = await lib.ensureAnonymousSession();
    expect(session.ok).toBe(true);

    const created = await lib.createCampaignRemote({
      name: "Mesa do Cliente",
      defaultUnit: "m",
      displayName: "Mestre",
      color: "#f59e0b",
    });
    if (!created.ok) {
      throw new Error(created.error);
    }
    const campaignId = created.data.campaign.id;
    expect(created.data.member.role).toBe("gm");
    expect(created.data.campaign.defaultUnit).toBe("m");

    const membership = await lib.getMyMembershipRemote(campaignId);
    expect(membership.ok && membership.data?.member.role).toBe("gm");

    const first = await lib.hydrateCampaignFromSupabase(campaignId, "gm");
    expect(first).not.toBeNull();
    expect(first!.scenes.length).toBeGreaterThan(0);
    expect(first!.characters.length).toBeGreaterThan(0);

    // Segunda hidratação lê do banco: tokens ocultos recompostos para o Mestre
    const second = await lib.hydrateCampaignFromSupabase(campaignId, "gm");
    const hiddenForGm = second!.scenes.flatMap((s) =>
      s.tokensState.tokens.filter((t) => t.hiddenFromPlayers),
    );
    expect(hiddenForGm.length).toBeGreaterThan(0);

    // Um jogador que entra pelo código não recebe esses tokens
    const { client: player } = await newAnonymousUser();
    const joined = await player.rpc("join_campaign", {
      p_invite_code: created.data.campaign.inviteCode,
      p_display_name: "Lyra",
      p_color: "#10b981",
    });
    expect(joined.error).toBeNull();
    const { data: rows } = await player
      .from("scenes")
      .select("tokens_state")
      .eq("campaign_id", campaignId);
    const playerTokenIds = (rows ?? []).flatMap(
      (r: { tokens_state: { tokens: Array<{ id: string }> } }) =>
        r.tokens_state.tokens.map((t) => t.id),
    );
    for (const hidden of hiddenForGm) {
      expect(playerTokenIds).not.toContain(hidden.id);
    }

    // Membros visíveis ao Mestre, e promoção pela RPC
    const members = await lib.fetchCampaignMembersRemote(campaignId);
    expect(members.ok && members.data.map((m) => m.role).sort()).toEqual([
      "gm",
      "player",
    ]);
    const playerMember =
      members.ok && members.data.find((m) => m.role === "player");
    if (!playerMember) {
      throw new Error("jogador não listado");
    }
    const promoted = await lib.setMemberRoleRemote(playerMember.id, "gm");
    expect(promoted.ok && promoted.data.role).toBe("gm");
  });

  it("mesa demo: reabre a mesma campanha", async () => {
    const a = await lib.openOrCreateDemoCampaignRemote({
      displayName: "Mestre",
      color: "#f59e0b",
    });
    const b = await lib.openOrCreateDemoCampaignRemote({
      displayName: "Mestre",
      color: "#f59e0b",
    });
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) {
      expect(b.data.campaign.id).toBe(a.data.campaign.id);
      expect(b.data.created).toBe(false);
    }
  });
});
