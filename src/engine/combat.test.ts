import { describe, expect, it } from "vitest";
import type { CombatEncounterState, CombatantEntry } from "@/types";
import {
  BestiaryImportError,
  SRD_BESTIARY_PRESETS,
  parseBestiaryFromJson,
  serializeBestiaryToJson,
} from "./bestiary55e";
import {
  CONDITIONS_55E,
  CONDITION_KEYS,
  advanceCombatTurn,
  conditionBreaksConcentration,
  getInitiativeModifiersFromConditions,
  projectEncounterForViewer,
  rewindCombatTurn,
  sortCombatantsByInitiative,
} from "./combat";

function makeCombatant(
  partial: Partial<CombatantEntry> & Pick<CombatantEntry, "id" | "name">,
): CombatantEntry {
  return {
    tokenId: partial.id,
    characterId: null,
    disposition: "ally",
    initiativeTotal: 10,
    dexModifier: 0,
    tieBreakerOrder: 0,
    conditions: [],
    ...partial,
  };
}

describe("src/engine/combat & bestiary55e", () => {
  describe("Catálogo de Condições D&D 5.5e (2024)", () => {
    it("contém as 14 condições oficiais + 3 tags de Weapon Mastery e concede Vantagem na Iniciativa para Invisible", () => {
      expect(CONDITION_KEYS).toHaveLength(17);
      expect(CONDITIONS_55E.Invisible.grantsInitiativeAdvantage).toBe(true);
      expect(CONDITIONS_55E.Incapacitated.imposesInitiativeDisadvantage).toBe(
        true,
      );
      expect(conditionBreaksConcentration("Stunned")).toBe(true);
      expect(conditionBreaksConcentration("Prone")).toBe(false);

      const mods = getInitiativeModifiersFromConditions([
        { key: "Invisible", remainingRounds: null },
      ]);
      expect(mods).toEqual({ advantageCount: 1, disadvantageCount: 0 });
    });
  });

  describe("sortCombatantsByInitiative", () => {
    it("ordena por maior iniciativa -> maior mod DES -> ordem estável tieBreakerOrder", () => {
      const list = [
        makeCombatant({
          id: "c1",
          name: "Goblin",
          initiativeTotal: 15,
          dexModifier: 2,
          tieBreakerOrder: 2,
        }),
        makeCombatant({
          id: "c2",
          name: "Kaelen",
          initiativeTotal: 15,
          dexModifier: 4,
          tieBreakerOrder: 3,
        }),
        makeCombatant({
          id: "c3",
          name: "Theron",
          initiativeTotal: 15,
          dexModifier: 2,
          tieBreakerOrder: 1,
        }),
        makeCombatant({
          id: "c4",
          name: "Dragão",
          initiativeTotal: 21,
          dexModifier: 0,
          tieBreakerOrder: 4,
        }),
      ];

      const sorted = sortCombatantsByInitiative(list);
      expect(sorted.map((c) => c.name)).toEqual([
        "Dragão",
        "Kaelen",
        "Theron",
        "Goblin",
      ]);
    });
  });

  describe("Avanço / Retrocesso de Turno e Expiração de Condições", () => {
    it("incrementa round ao fechar o ciclo e expira condições temporárias no início do turno", () => {
      const initial: CombatEncounterState = {
        active: true,
        sceneId: "scene-1",
        round: 1,
        activeTurnIndex: 0,
        combatants: [
          makeCombatant({
            id: "hero",
            name: "Theron",
            initiativeTotal: 18,
            conditions: [{ key: "Vexed", remainingRounds: 1 }],
          }),
          makeCombatant({
            id: "foe",
            name: "Esqueleto",
            initiativeTotal: 12,
            conditions: [
              { key: "Sapped", remainingRounds: 1 },
              { key: "Poisoned", remainingRounds: null },
            ],
          }),
        ],
      };

      // Avança para índice 1 (Esqueleto): Sapped(1) expira, Poisoned(null) permanece!
      const step1 = advanceCombatTurn(initial);
      expect(step1.state.round).toBe(1);
      expect(step1.state.activeTurnIndex).toBe(1);
      expect(step1.expiredConditions).toEqual(["Sapped"]);
      expect(step1.activeCombatant?.conditions).toEqual([
        { key: "Poisoned", remainingRounds: null },
      ]);

      // Avança novamente -> volta ao índice 0 (Theron) na Rodada 2 e expira Vexed(1)!
      const step2 = advanceCombatTurn(step1.state);
      expect(step2.state.round).toBe(2);
      expect(step2.state.activeTurnIndex).toBe(0);
      expect(step2.expiredConditions).toEqual(["Vexed"]);
      expect(step2.activeCombatant?.conditions).toEqual([]);

      // Retrocede turno -> volta ao índice 1 na Rodada 1
      const rewound = rewindCombatTurn(step2.state);
      expect(rewound.state.round).toBe(1);
      expect(rewound.state.activeTurnIndex).toBe(1);
    });
  });

  describe("Segurança de Visão (`projectEncounterForViewer`)", () => {
    it("oculta inimigos hiddenFromPlayers dos jogadores sem vazar nome nem token no turno deles", () => {
      const encounter: CombatEncounterState = {
        active: true,
        sceneId: "crypt",
        round: 1,
        activeTurnIndex: 1, // Turno do Guardião oculto!
        combatants: [
          makeCombatant({ id: "theron", name: "Theron", tokenId: "tok-theron" }),
          makeCombatant({
            id: "boss",
            name: "Guardião de Ossos",
            tokenId: "tok-boss",
            disposition: "hostile",
            hiddenFromPlayers: true,
          }),
        ],
      };

      const gmView = projectEncounterForViewer(encounter, "gm");
      expect(gmView.visibleCombatants).toHaveLength(2);
      expect(gmView.activeCombatantId).toBe("boss");
      expect(gmView.hiddenTurnActive).toBe(false);

      const playerView = projectEncounterForViewer(encounter, "player");
      expect(playerView.visibleCombatants).toHaveLength(1);
      expect(playerView.visibleCombatants[0]?.name).toBe("Theron");
      expect(playerView.activeCombatantId).toBeNull();
      expect(playerView.activeTokenId).toBeNull();
      expect(playerView.hiddenTurnActive).toBe(true);
    });
  });

  describe("Bestiário SRD 5.2 e Importação/Exportação JSON", () => {
    it("fornece 5 blocos de estatísticas SRD prontos e reimporta JSON com validação", () => {
      expect(SRD_BESTIARY_PRESETS.length).toBeGreaterThanOrEqual(5);
      const serialized = serializeBestiaryToJson(SRD_BESTIARY_PRESETS);
      const parsed = parseBestiaryFromJson(serialized);
      expect(parsed).toHaveLength(SRD_BESTIARY_PRESETS.length);
      expect(parsed[4]?.name).toBe("Dragão Vermelho Jovem");

      expect(() => parseBestiaryFromJson("invalido")).toThrow(
        BestiaryImportError,
      );
      expect(() => parseBestiaryFromJson("[]")).toThrow(BestiaryImportError);
    });
  });
});
