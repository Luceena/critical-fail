import { describe, expect, it } from "vitest";
import {
  CharacterImportError,
  MAX_ATTUNED_ITEMS,
  applyFullLongRestToSheet,
  buildWeaponAttackStats,
  calculateInitiativeBonus,
  calculateSavingThrowBonus,
  calculateSpellcastingStats,
  countAttunedItems,
  createBlankCharacterSheet,
  parseCharacterSheetFromJson,
  serializeCharacterSheetToJson,
} from "./character";
import {
  DEMO_CLERIC_SHEET,
  DEMO_FIGHTER_SHEET,
  DEMO_ROGUE_SHEET,
  DEMO_WIZARD_SHEET,
  createDemoCampaignCharacters,
} from "./presets55e";

describe("src/engine/character & presets55e", () => {
  it("fornece os 4 personagens demo D&D 5.5e de nível 5 com metadados semânticos", () => {
    const demoParty = createDemoCampaignCharacters("mesa-demo-55e");
    expect(demoParty).toHaveLength(4);
    expect(demoParty.map((c) => c.sheet.classKey)).toEqual([
      "fighter",
      "wizard",
      "rogue",
      "cleric",
    ]);
    expect(DEMO_FIGHTER_SHEET.level).toBe(5);
    expect(DEMO_WIZARD_SHEET.spellcasting.ability).toBe("int");
    expect(DEMO_ROGUE_SHEET.weapons.some((w) => w.isNickWeapon)).toBe(true);
    expect(DEMO_CLERIC_SHEET.isConcentrating).toBe(true);
  });

  describe("buildWeaponAttackStats", () => {
    it("soma modificador de atributo, proficiência e bônus mágico ao ataque e à fórmula de dano", () => {
      const longsword = DEMO_FIGHTER_SHEET.weapons[0]!;
      const stats = buildWeaponAttackStats(DEMO_FIGHTER_SHEET, longsword);

      // Guerreiro nível 5: FOR 18 (+4), Prof (+3), Espada +1 -> Ataque +8, Dano 1d8[slashing] + 5
      expect(stats.abilityModifier).toBe(4);
      expect(stats.proficiencyBonus).toBe(3);
      expect(stats.magicBonus).toBe(1);
      expect(stats.totalAttackBonus).toBe(8);
      expect(stats.resolvedDamageFormula).toBe("1d8[slashing] + 5");
      expect(stats.grazeDamage).toBeNull();
      expect(stats.toppleSaveDc).toBeNull();
    });

    it("calcula CD de Topple e dano de Graze quando a arma possui essas maestrias", () => {
      const maul = DEMO_FIGHTER_SHEET.weapons[1]!; // Topple
      const maulStats = buildWeaponAttackStats(DEMO_FIGHTER_SHEET, maul);
      expect(maulStats.toppleSaveDc).toBe(8 + 3 + 4); // 15

      const greatswordSheet = createBlankCharacterSheet({
        level: 5,
        abilityScores: {
          str: 18,
          dex: 10,
          con: 14,
          int: 10,
          wis: 10,
          cha: 10,
        },
      });
      const grazeStats = buildWeaponAttackStats(greatswordSheet, {
        id: "gs",
        name: "Espada Grande",
        category: "sword",
        ability: "str",
        proficient: true,
        magicBonus: 0,
        damageFormula: "2d6[slashing]",
        weaponMastery: "Graze",
      });
      expect(grazeStats.grazeDamage).toBe(4);
      expect(grazeStats.resolvedDamageFormula).toBe("2d6[slashing] + 4");
    });
  });

  describe("Salvaguardas, Iniciativa e Conjuração", () => {
    it("calcula salvaguardas, iniciativa e CD/ataque mágico da Maga", () => {
      expect(calculateSavingThrowBonus(DEMO_WIZARD_SHEET, "int")).toBe(7); // +4 INT +3 prof
      expect(calculateSavingThrowBonus(DEMO_WIZARD_SHEET, "str")).toBe(-1); // -1 FOR sem prof
      expect(calculateInitiativeBonus(DEMO_ROGUE_SHEET)).toBe(4);

      const spellStats = calculateSpellcastingStats(DEMO_WIZARD_SHEET);
      expect(spellStats).toEqual({
        ability: "int",
        saveDc: 15, // 8 + 3 + 4
        attackBonus: 7, // 3 + 4
      });
      expect(calculateSpellcastingStats(DEMO_FIGHTER_SHEET)).toBeNull();
    });
  });

  describe("applyFullLongRestToSheet", () => {
    it("recupera PV, 100% dos Dados de Vida, slots de magia, reseta economia de turno e reduz 1 nível de Exaustão", () => {
      const wornWizard = {
        ...structuredClone(DEMO_WIZARD_SHEET),
        hpCurrent: 9,
        hpTemp: 6,
        hitDiceRemaining: 1,
        exhaustion: 2 as const,
        deathSaves: { successes: 2 as const, failures: 1 as const },
        actionEconomy: {
          actionUsed: true,
          bonusActionUsed: true,
          reactionUsed: true,
          nickUsed: false,
        },
        spellcasting: {
          ...structuredClone(DEMO_WIZARD_SHEET.spellcasting),
          slots: {
            1: { used: 4, max: 4 },
            2: { used: 2, max: 3 },
            3: { used: 2, max: 2 },
          },
        },
      };

      const rested = applyFullLongRestToSheet(wornWizard);
      expect(rested.hpCurrent).toBe(32);
      expect(rested.hpTemp).toBe(0);
      expect(rested.hitDiceRemaining).toBe(5);
      expect(rested.exhaustion).toBe(1);
      expect(rested.deathSaves).toEqual({ successes: 0, failures: 0 });
      expect(rested.actionEconomy.actionUsed).toBe(false);
      expect(rested.spellcasting.slots[1]?.used).toBe(0);
      expect(rested.spellcasting.slots[3]?.used).toBe(0);
    });
  });

  describe("Importação / Exportação JSON e limite de Attunement", () => {
    it("exporta e reimporta uma ficha completa preservando os dados", () => {
      const json = serializeCharacterSheetToJson(DEMO_ROGUE_SHEET);
      const reimported = parseCharacterSheetFromJson(json);

      expect(reimported.name).toBe("Kaelen Passo-Sombrio");
      expect(reimported.classKey).toBe("rogue");
      expect(reimported.skills.stealth).toBe("expertise");
      expect(reimported.weapons).toHaveLength(3);
    });

    it("limita itens sintonizados a no máximo 3 ao importar JSON adulterado", () => {
      const overloaded = {
        ...structuredClone(DEMO_FIGHTER_SHEET),
        inventory: [
          { id: "1", name: "Anel 1", quantity: 1, attuned: true },
          { id: "2", name: "Anel 2", quantity: 1, attuned: true },
          { id: "3", name: "Manto 3", quantity: 1, attuned: true },
          { id: "4", name: "Bota 4", quantity: 1, attuned: true },
        ],
      };

      const parsed = parseCharacterSheetFromJson(JSON.stringify(overloaded));
      expect(countAttunedItems(parsed)).toBe(MAX_ATTUNED_ITEMS);
    });

    it("lança CharacterImportError para JSON inválido ou sem atributos obrigatórios", () => {
      expect(() => parseCharacterSheetFromJson("{invalido")).toThrow(
        CharacterImportError,
      );
      expect(() =>
        parseCharacterSheetFromJson(JSON.stringify({ name: "" })),
      ).toThrow(CharacterImportError);
      expect(() =>
        parseCharacterSheetFromJson(
          JSON.stringify({ name: "Sem Atributos", abilityScores: { str: 10 } }),
        ),
      ).toThrow(CharacterImportError);
    });
  });
});
