import { describe, expect, it } from "vitest";
import type {
  CombatEncounterState,
  CombatantEntry,
  SceneToken,
  TacticalScene,
} from "@/types";
import { projectEncounterForViewer } from "./combat";
import {
  mergeHiddenTokens,
  projectEncounterForPlayers,
  projectSceneForPlayers,
  splitHiddenTemplates,
  splitHiddenTokens,
} from "./secrecy";

function token(id: string, hidden = false): SceneToken {
  return {
    id,
    name: id,
    position: { xFeet: 0, yFeet: 0 },
    sizeFeet: 5,
    hpCurrent: 10,
    hpMax: 10,
    hpTemp: 0,
    exhaustion: 0,
    heroicInspiration: false,
    disposition: "hostile",
    color: "#ffffff",
    ...(hidden ? { hiddenFromPlayers: true } : {}),
  };
}

function scene(tokens: SceneToken[]): TacticalScene {
  return {
    id: "s1",
    campaignId: "c1",
    name: "Cripta",
    mapImageUrl: null,
    gridSizePx: 52,
    gridOffsetX: 0,
    gridOffsetY: 0,
    fogState: { enabled: false, revealedCells: [] },
    tokensState: { tokens },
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

function encounter(
  combatants: CombatantEntry[],
  activeTurnIndex: number,
): CombatEncounterState {
  return { active: true, sceneId: "s1", round: 2, activeTurnIndex, combatants };
}

describe("splitHiddenTokens / mergeHiddenTokens", () => {
  it("separa tokens ocultos e recompõe a cena do Mestre sem duplicar", () => {
    const original = scene([token("a"), token("goblin", true), token("b")]);
    const { visibleTokens, hiddenTokens } = splitHiddenTokens(
      original.tokensState.tokens,
    );
    expect(visibleTokens.map((t) => t.id)).toEqual(["a", "b"]);
    expect(hiddenTokens.map((t) => t.id)).toEqual(["goblin"]);

    const merged = mergeHiddenTokens(
      scene([...visibleTokens, token("goblin")]),
      hiddenTokens,
    );
    expect(merged.tokensState.tokens.map((t) => t.id)).toEqual([
      "a",
      "b",
      "goblin",
    ]);
    expect(merged.tokensState.tokens[2]?.hiddenFromPlayers).toBe(true);
  });

  it("templates presos a token oculto também ficam na camada do Mestre", () => {
    const base = scene([token("a"), token("goblin", true)]);
    const withTemplates: TacticalScene = {
      ...base,
      tokensState: {
        ...base.tokensState,
        templates: [
          { id: "aura-a", kind: "Emanation", color: "#fff", originFeet: { xFeet: 0, yFeet: 0 }, sizeFeet: 10, rotationDeg: 0, attachedTokenId: "a" },
          { id: "aura-goblin", kind: "Emanation", color: "#f00", originFeet: { xFeet: 0, yFeet: 0 }, sizeFeet: 10, rotationDeg: 0, attachedTokenId: "goblin" },
          { id: "livre", kind: "Sphere", color: "#0f0", originFeet: { xFeet: 5, yFeet: 5 }, sizeFeet: 20, rotationDeg: 0 },
        ],
      },
    };
    const projected = projectSceneForPlayers(withTemplates);
    expect(projected.tokensState.templates?.map((t) => t.id)).toEqual([
      "aura-a",
      "livre",
    ]);

    const { hiddenTemplates } = splitHiddenTemplates(
      withTemplates.tokensState.templates ?? [],
      new Set(["goblin"]),
    );
    const merged = mergeHiddenTokens(projected, [token("goblin", true)], hiddenTemplates);
    expect(merged.tokensState.templates?.map((t) => t.id)).toEqual([
      "aura-a",
      "livre",
      "aura-goblin",
    ]);
  });

  it("projectSceneForPlayers remove os ocultos", () => {
    const projected = projectSceneForPlayers(
      scene([token("a"), token("goblin", true)]),
    );
    expect(projected.tokensState.tokens.map((t) => t.id)).toEqual(["a"]);
  });
});

describe("projectEncounterForPlayers", () => {
  const list = [
    combatant("lyra", { characterId: "char-lyra" }),
    combatant("goblin", { hiddenFromPlayers: true }),
    combatant("ogro", { tokenId: "tok-ogro" }),
    combatant("thorin", { characterId: "char-thorin" }),
  ];

  it("remapeia o índice do turno ativo para a lista visível", () => {
    const projected = projectEncounterForPlayers(encounter(list, 3));
    expect(projected.combatants.map((c) => c.id)).toEqual([
      "lyra",
      "ogro",
      "thorin",
    ]);
    expect(projected.activeTurnIndex).toBe(2);
    expect(projected.hiddenTurnActive).toBeUndefined();
  });

  it("turno de combatente oculto vira índice -1 com hiddenTurnActive", () => {
    const projected = projectEncounterForPlayers(encounter(list, 1));
    expect(projected.activeTurnIndex).toBe(-1);
    expect(projected.hiddenTurnActive).toBe(true);

    const view = projectEncounterForViewer(projected, "player");
    expect(view.hiddenTurnActive).toBe(true);
    expect(view.activeCombatantId).toBeNull();
  });

  it("combatente cujo token está oculto também some", () => {
    const projected = projectEncounterForPlayers(
      encounter(list, 2),
      new Set(["tok-ogro"]),
    );
    expect(projected.combatants.map((c) => c.id)).toEqual(["lyra", "thorin"]);
    expect(projected.activeTurnIndex).toBe(-1);
  });

  it("encontro vazio mantém índice 0", () => {
    const projected = projectEncounterForPlayers({
      active: false,
      sceneId: null,
      round: 1,
      activeTurnIndex: 0,
      combatants: [],
    });
    expect(projected.activeTurnIndex).toBe(0);
    expect(projected.combatants).toEqual([]);
  });

  it("não propaga hiddenTurnActive antigo quando o turno volta a ser visível", () => {
    const projected = projectEncounterForPlayers({
      ...encounter(list, 0),
      hiddenTurnActive: true,
    });
    expect(projected.hiddenTurnActive).toBeUndefined();
    expect(projected.activeTurnIndex).toBe(0);
  });
});
