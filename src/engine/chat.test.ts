import { describe, expect, it } from "vitest";
import type { RoomLogEntry } from "@/types/room";
import { rollDice } from "./dice";
import {
  BLIND_ROLL_MASKED_TEXT,
  filterVisibleLogsForViewer,
  parseChatInput,
  projectLogEntryForViewer,
} from "./chat";

function createSampleRollEntry(
  visibility: "public" | "gm_only" | "blind",
  authorId = "player-1",
  authorRole: "gm" | "player" = "player",
): RoomLogEntry {
  return {
    id: `log-${visibility}`,
    campaignId: "mesa-demo-55e",
    authorId,
    authorName: authorRole === "gm" ? "Mestre" : "Lyra",
    authorRole,
    authorColor: "#34d399",
    visibility,
    kind: "roll",
    payload: {
      text: "Percepção",
      rollResult: rollDice("1d20 + 5", () => 0.99), // 20 + 5 = 25
    },
    createdAt: "2026-11-27T19:00:00.000Z",
  };
}

describe("src/engine/chat", () => {
  describe("parseChatInput", () => {
    it("identifica entrada vazia e mensagens de texto livre", () => {
      expect(parseChatInput("   ")).toEqual({ type: "empty" });
      expect(parseChatInput("Avanço cautelosamente pelo corredor.")).toEqual({
        type: "chat",
        text: "Avanço cautelosamente pelo corredor.",
        visibility: "public",
      });
      // Texto puro quando seletor está em 'blind' cai para 'gm_only'
      expect(parseChatInput("Sussurro ao Mestre", "blind")).toEqual({
        type: "chat",
        text: "Sussurro ao Mestre",
        visibility: "gm_only",
      });
    });

    it("interpreta /r, /roll, /gm e /blind normalizando expressões e rótulo `#`", () => {
      expect(parseChatInput("/r d20+5")).toEqual({
        type: "roll",
        expression: "1d20 + 5",
        visibility: "public",
      });

      expect(
        parseChatInput("/ROLL 1d8[slashing] + 2d6[fire] + 4 # Espada Solar"),
      ).toEqual({
        type: "roll",
        expression: "1d8[slashing] + 2d6[fire] + 4",
        visibility: "public",
        flavor: "Espada Solar",
      });

      expect(parseChatInput("/gm 2d20kh1 + 7")).toEqual({
        type: "roll",
        expression: "2d20kh1 + 7",
        visibility: "gm_only",
      });

      expect(parseChatInput("/blind 1d20 + 3 # Furtividade")).toEqual({
        type: "roll",
        expression: "1d20 + 3",
        visibility: "blind",
        flavor: "Furtividade",
      });
    });

    it("retorna erro amigável para comandos desconhecidos ou fórmulas inválidas", () => {
      const unknown = parseChatInput("/whisper oi");
      expect(unknown.type).toBe("error");

      const missingExpr = parseChatInput("/r   ");
      expect(missingExpr.type).toBe("error");

      const badDice = parseChatInput("/blind 2d0 + 5");
      expect(badDice.type).toBe("error");
    });
  });

  describe("Regras de visibilidade (`public`, `gm_only`, `blind`)", () => {
    const gmViewer = { memberId: "gm-1", role: "gm" as const };
    const authorPlayer = { memberId: "player-1", role: "player" as const };
    const otherPlayer = { memberId: "player-2", role: "player" as const };

    it("exibe rolagens 'public' integralmente para Mestre e todos os Jogadores", () => {
      const pub = createSampleRollEntry("public");
      expect(projectLogEntryForViewer(pub, gmViewer).viewType).toBe("full");
      expect(projectLogEntryForViewer(pub, authorPlayer).viewType).toBe("full");
      expect(projectLogEntryForViewer(pub, otherPlayer).viewType).toBe("full");
    });

    it("restringe 'gm_only' ao Mestre e ao próprio autor, ocultando para outros jogadores", () => {
      const playerWhisperRoll = createSampleRollEntry("gm_only", "player-1");
      expect(
        projectLogEntryForViewer(playerWhisperRoll, gmViewer).viewType,
      ).toBe("full");
      expect(
        projectLogEntryForViewer(playerWhisperRoll, authorPlayer).viewType,
      ).toBe("full");
      expect(
        projectLogEntryForViewer(playerWhisperRoll, otherPlayer).viewType,
      ).toBe("hidden");

      const gmSecretRoll = createSampleRollEntry("gm_only", "gm-1", "gm");
      expect(projectLogEntryForViewer(gmSecretRoll, gmViewer).viewType).toBe(
        "full",
      );
      expect(
        projectLogEntryForViewer(gmSecretRoll, authorPlayer).viewType,
      ).toBe("hidden");
    });

    it("mascara 'blind' para Jogadores (inclusive o próprio autor!) e revela resultado real ao Mestre", () => {
      const blindEntry = createSampleRollEntry("blind", "player-1");

      const gmView = projectLogEntryForViewer(blindEntry, gmViewer);
      expect(gmView.viewType).toBe("full");
      if (gmView.viewType === "full") {
        expect(gmView.entry.payload.rollResult?.total).toBe(25);
      }

      const authorView = projectLogEntryForViewer(blindEntry, authorPlayer);
      expect(authorView).toEqual({
        viewType: "blind_masked",
        entryId: "log-blind",
        authorId: "player-1",
        authorName: "Lyra",
        authorRole: "player",
        authorColor: "#34d399",
        createdAt: "2026-11-27T19:00:00.000Z",
        maskedText: BLIND_ROLL_MASKED_TEXT,
        flavor: "Percepção",
      });
      // Garante que nenhum dado da rolagem vaza no objeto mascarado
      expect("entry" in authorView).toBe(false);
    });

    it("filtra listas completas removendo itens ocultos para jogadores", () => {
      const entries = [
        createSampleRollEntry("public", "player-1"),
        createSampleRollEntry("gm_only", "gm-1", "gm"),
        createSampleRollEntry("blind", "player-1"),
      ];

      const forGm = filterVisibleLogsForViewer(entries, gmViewer);
      expect(forGm).toHaveLength(3);
      expect(forGm.every((item) => item.viewType === "full")).toBe(true);

      const forOtherPlayer = filterVisibleLogsForViewer(entries, otherPlayer);
      expect(forOtherPlayer).toHaveLength(2);
      expect(forOtherPlayer[0]?.viewType).toBe("full");
      expect(forOtherPlayer[1]?.viewType).toBe("blind_masked");
    });
  });
});
