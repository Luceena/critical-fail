import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_CLERIC_SHEET, DEMO_WIZARD_SHEET } from "@/engine";
import { useCharacterStore } from "./useCharacterStore";
import { useCombatStore } from "./useCombatStore";
import { useRoomStore } from "./useRoomStore";
import { useSceneStore } from "./useSceneStore";

describe("Fase 5.5 — Automação de Tokens, Emanation/Concentração e Iniciativa", () => {
  const campaignId = "teste-fase-55";

  beforeEach(() => {
    useRoomStore.getState().joinRoom(campaignId);
    // Os cenários abaixo montam cenas e encontros: ações de Mestre.
    useRoomStore.getState().setDemoRole("gm");
    useCharacterStore.getState().initCampaignCharacters(campaignId);
    useSceneStore.getState().initCampaignScenes(campaignId);
    useCombatStore.getState().initCampaignCombat(campaignId);
  });

  it("evita duplicatas em addTokenFromCharacter selecionando o token existente na cena ativa", () => {
    // Cria uma cena vazia para testar inserção limpa
    const blankScene = useSceneStore.getState().createScene("Arena Vazia")!;
    expect(blankScene.tokensState.tokens).toHaveLength(0);

    const fighter = useCharacterStore
      .getState()
      .characters.find((c) => c.sheet.classKey === "fighter")!;

    const firstToken = useSceneStore.getState().addTokenFromCharacter(fighter);
    expect(firstToken).not.toBeNull();

    const secondToken = useSceneStore.getState().addTokenFromCharacter(fighter);
    expect(secondToken?.id).toBe(firstToken?.id);

    const activeScene = useSceneStore
      .getState()
      .scenes.find((s) => s.id === blankScene.id)!;
    expect(activeScene.tokensState.tokens).toHaveLength(1);
    expect(useSceneStore.getState().selectedTokenId).toBe(firstToken?.id);
    expect(useSceneStore.getState().cameraFocusRequest).not.toBeNull();
  });

  it("cria token automaticamente ao conjurar Emanation, não empilha duplicatas e remove ao perder Concentração", () => {
    const arena = useSceneStore.getState().createScene("Santuário Solar")!;
    const cleric = useCharacterStore
      .getState()
      .characters.find((c) => c.sheet.classKey === "cleric")!;
    const spiritGuardians = DEMO_CLERIC_SHEET.spellcasting.spells.find(
      (sp) => sp.id === "sp-spirit-guardians",
    )!;

    expect(spiritGuardians.areaTemplate).toEqual({
      kind: "Emanation",
      sizeFeet: 15,
      color: "#f59e0b",
    });

    // 1. Conjura Guardiões Espirituais numa cena onde a Clériga ainda não tinha token
    useCharacterStore.getState().castPreparedSpell(cleric.id, spiritGuardians);

    let updatedArena = useSceneStore
      .getState()
      .scenes.find((s) => s.id === arena.id)!;
    const clericToken = updatedArena.tokensState.tokens.find(
      (t) => t.characterId === cleric.id,
    );
    expect(clericToken).toBeDefined();
    expect(updatedArena.tokensState.templates).toHaveLength(1);
    expect(updatedArena.tokensState.templates?.[0]).toMatchObject({
      kind: "Emanation",
      sizeFeet: 15,
      attachedTokenId: clericToken!.id,
      casterCharacterId: cleric.id,
      concentrationLinked: true,
    });

    // 2. Conjura novamente: deve substituir a Emanation anterior sem empilhar cópias
    useCharacterStore.getState().castPreparedSpell(cleric.id, spiritGuardians);
    updatedArena = useSceneStore
      .getState()
      .scenes.find((s) => s.id === arena.id)!;
    expect(updatedArena.tokensState.templates).toHaveLength(1);

    // 3. Falha em Salvaguarda de Concentração (CD 40 impossível) -> remove automaticamente a Emanation!
    useCharacterStore
      .getState()
      .rollConcentrationSave(cleric.id, 40, "Guardiões Espirituais");

    const refreshedCleric = useCharacterStore
      .getState()
      .characters.find((c) => c.id === cleric.id)!;
    expect(refreshedCleric.sheet.isConcentrating).toBe(false);

    updatedArena = useSceneStore
      .getState()
      .scenes.find((s) => s.id === arena.id)!;
    expect(updatedArena.tokensState.templates).toHaveLength(0);

    // 4. Conjura de novo e encerra Concentração manualmente na ficha -> também remove!
    useCharacterStore.getState().castPreparedSpell(cleric.id, spiritGuardians);
    updatedArena = useSceneStore
      .getState()
      .scenes.find((s) => s.id === arena.id)!;
    expect(updatedArena.tokensState.templates).toHaveLength(1);

    useCharacterStore
      .getState()
      .updateCharacterSheet(cleric.id, (prev) => ({
        ...prev,
        isConcentrating: false,
        concentratingSpellName: undefined,
      }));

    updatedArena = useSceneStore
      .getState()
      .scenes.find((s) => s.id === arena.id)!;
    expect(updatedArena.tokensState.templates).toHaveLength(0);
  });

  it("arma automaticamente a ferramenta template para Bola de Fogo (Sphere) e Mãos Flamejantes (Cone)", () => {
    const arena = useSceneStore.getState().createScene("Pátio Arcano")!;
    const wizard = useCharacterStore
      .getState()
      .characters.find((c) => c.sheet.classKey === "wizard")!;
    const fireball = DEMO_WIZARD_SHEET.spellcasting.spells.find(
      (sp) => sp.id === "sp-fireball",
    )!;
    const burningHands = DEMO_WIZARD_SHEET.spellcasting.spells.find(
      (sp) => sp.id === "sp-burning-hands",
    )!;

    // Abre a ficha antes de conjurar para garantir que ela fecha ao armar área no mapa
    useCharacterStore.getState().openSheet(wizard.id);
    expect(useCharacterStore.getState().isSheetOpen).toBe(true);

    useCharacterStore.getState().castPreparedSpell(wizard.id, fireball);

    expect(useCharacterStore.getState().isSheetOpen).toBe(false);
    expect(useSceneStore.getState().activeTool).toBe("template");
    expect(useSceneStore.getState().pendingSpellAreaPrompt).toBe(
      "Bola de Fogo",
    );
    expect(useSceneStore.getState().templateDraft).toMatchObject({
      kind: "Sphere",
      sizeFeet: 20,
      label: "Bola de Fogo",
    });

    // Jogador clica no grid para posicionar a Bola de Fogo
    useSceneStore.getState().placeAreaTemplate({ xFeet: 45, yFeet: 30 });

    expect(useSceneStore.getState().activeTool).toBe("select");
    expect(useSceneStore.getState().pendingSpellAreaPrompt).toBeNull();

    const updatedArena = useSceneStore
      .getState()
      .scenes.find((s) => s.id === arena.id)!;
    expect(updatedArena.tokensState.templates).toHaveLength(1);
    expect(updatedArena.tokensState.templates?.[0]).toMatchObject({
      kind: "Sphere",
      sizeFeet: 20,
      label: "Bola de Fogo",
      originFeet: { xFeet: 45, yFeet: 30 },
    });

    // Testa também Mãos Flamejantes (Cone 15 ft)
    useCharacterStore.getState().castPreparedSpell(wizard.id, burningHands);
    expect(useSceneStore.getState().activeTool).toBe("template");
    expect(useSceneStore.getState().templateDraft).toMatchObject({
      kind: "Cone",
      sizeFeet: 15,
      label: "Mãos Flamejantes",
    });
  });

  it("registra e ordena rolagens de Iniciativa automaticamente no Turn Order e permite edição manual", () => {
    const characters = useCharacterStore.getState().characters;
    const fighter = characters.find((c) => c.sheet.classKey === "fighter")!;
    const rogue = characters.find((c) => c.sheet.classKey === "rogue")!;
    const wizard = characters.find((c) => c.sheet.classKey === "wizard")!;

    expect(useCombatStore.getState().encounter.active).toBe(false);
    expect(useCombatStore.getState().isTurnOrderOpen).toBe(false);

    // Jogadores clicam em Iniciativa
    useCharacterStore.getState().rollInitiative(fighter.id);
    useCharacterStore.getState().rollInitiative(rogue.id);
    useCharacterStore.getState().rollInitiative(wizard.id);

    let combat = useCombatStore.getState();
    expect(combat.encounter.active).toBe(true);
    expect(combat.isTurnOrderOpen).toBe(true);
    expect(combat.encounter.combatants).toHaveLength(3);

    // Rerrolar iniciativa do mesmo personagem atualiza sem duplicar entrada
    useCharacterStore.getState().rollInitiative(rogue.id);
    combat = useCombatStore.getState();
    expect(combat.encounter.combatants).toHaveLength(3);

    // Todos vinculados aos seus tokens da cena ativa
    for (const entry of combat.encounter.combatants) {
      expect(entry.tokenId).not.toBeNull();
    }

    // Edição manual dos números de iniciativa reordena do maior para o menor
    const fighterEntry = combat.encounter.combatants.find(
      (c) => c.characterId === fighter.id,
    )!;
    const rogueEntry = combat.encounter.combatants.find(
      (c) => c.characterId === rogue.id,
    )!;
    const wizardEntry = combat.encounter.combatants.find(
      (c) => c.characterId === wizard.id,
    )!;

    useCombatStore.getState().setCombatantInitiative(fighterEntry.id, 12);
    useCombatStore.getState().setCombatantInitiative(wizardEntry.id, 24);
    useCombatStore.getState().setCombatantInitiative(rogueEntry.id, 19);

    const reordered = useCombatStore.getState().encounter.combatants;
    expect(reordered.map((c) => c.characterId)).toEqual([
      wizard.id,
      rogue.id,
      fighter.id,
    ]);
    expect(reordered.map((c) => c.initiativeTotal)).toEqual([24, 19, 12]);
  });
});
