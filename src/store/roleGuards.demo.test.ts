import { beforeEach, describe, expect, it } from "vitest";
import { GM_ONLY_DENIED_MESSAGE } from "@/engine";
import { useCharacterStore } from "./useCharacterStore";
import { useCombatStore } from "./useCombatStore";
import { useRoomStore } from "./useRoomStore";
import { useSceneStore } from "./useSceneStore";

/**
 * Modo demo local (sem Supabase): o seletor Mestre/Jogador continua
 * funcionando, mas as ações de Mestre também são checadas nas stores.
 */
describe("Modo demo local · seletor de papel e checagens", () => {
  const campaignId = "teste-papeis-demo";

  beforeEach(() => {
    useRoomStore.getState().joinRoom(campaignId);
    useCharacterStore.getState().initCampaignCharacters(campaignId);
    useSceneStore.getState().initCampaignScenes(campaignId);
    useCombatStore.getState().initCampaignCombat(campaignId);
    useRoomStore.setState({ notices: [] });
  });

  it("roda em modo local-demo e permite alternar o papel da aba", () => {
    expect(useRoomStore.getState().runtimeMode).toBe("local-demo");
    expect(useRoomStore.getState().membershipStatus).toBe("local");

    useRoomStore.getState().setDemoRole("gm");
    expect(useRoomStore.getState().self?.role).toBe("gm");
    useRoomStore.getState().setDemoRole("player");
    expect(useRoomStore.getState().self?.role).toBe("player");
  });

  it("entregar ficha não existe no modo demo (fichas sem dono já são de todos)", async () => {
    useRoomStore.getState().setDemoRole("gm");
    const first = useCharacterStore.getState().characters[0]!;
    const ok = await useCharacterStore
      .getState()
      .setCharacterOwner(first.id, "qualquer");
    expect(ok).toBe(false);
    expect(
      useCharacterStore.getState().characters.find((c) => c.id === first.id)
        ?.ownerMemberId,
    ).toBe(first.ownerMemberId);
  });

  it("como Jogador: não oculta token, não mexe na névoa nem cria cena", () => {
    useRoomStore.getState().setDemoRole("gm");
    const arena = useSceneStore.getState().createScene("Arena")!;
    useSceneStore.getState().addCustomToken({
      name: "Ogro",
      sizeFeet: 10,
      hpMax: 59,
      disposition: "hostile",
      color: "#ef4444",
    });
    const ogro = useSceneStore
      .getState()
      .scenes.find((s) => s.id === arena.id)!
      .tokensState.tokens.find((t) => t.name === "Ogro")!;

    useRoomStore.getState().setDemoRole("player");
    useSceneStore.getState().toggleTokenHidden(ogro.id);
    useSceneStore.getState().setFogEnabled(true);
    const created = useSceneStore.getState().createScene("Outra");

    const current = useSceneStore
      .getState()
      .scenes.find((s) => s.id === arena.id)!;
    expect(
      current.tokensState.tokens.find((t) => t.id === ogro.id)
        ?.hiddenFromPlayers,
    ).toBeFalsy();
    expect(current.fogState.enabled).toBe(false);
    expect(created).toBeNull();
    expect(useRoomStore.getState().notices.at(-1)?.text).toBe(
      GM_ONLY_DENIED_MESSAGE,
    );
  });

  it("como Jogador: aplica dano só em fichas jogáveis, nunca em inimigos", () => {
    useRoomStore.getState().setDemoRole("gm");
    const arena = useSceneStore.getState().createScene("Arena de Dano")!;
    const fighter = useCharacterStore
      .getState()
      .characters.find((c) => c.sheet.classKey === "fighter")!;
    const heroToken = useSceneStore.getState().addTokenFromCharacter(fighter)!;
    useSceneStore.getState().addCustomToken({
      name: "Goblin",
      sizeFeet: 5,
      hpMax: 7,
      disposition: "hostile",
      color: "#ef4444",
    });
    const goblin = useSceneStore
      .getState()
      .scenes.find((s) => s.id === arena.id)!
      .tokensState.tokens.find((t) => t.name === "Goblin")!;

    useRoomStore.getState().setDemoRole("player");
    const hpBefore = fighter.sheet.hpCurrent;
    useCombatStore
      .getState()
      .applyBatchVitalChange([goblin.id, heroToken.id], "damage", 3);

    const goblinAfter = useSceneStore
      .getState()
      .scenes.find((s) => s.id === arena.id)!
      .tokensState.tokens.find((t) => t.id === goblin.id)!;
    expect(goblinAfter.hpCurrent).toBe(7);
    // Fichas pré-geradas (sem dono) são jogáveis por qualquer aba no modo demo.
    expect(
      useCharacterStore.getState().characters.find((c) => c.id === fighter.id)!
        .sheet.hpCurrent,
    ).toBe(hpBefore - 3);
  });

  it("como Jogador: avança só o turno de personagem jogável", () => {
    useRoomStore.getState().setDemoRole("gm");
    useSceneStore.getState().createScene("Arena de Turnos");
    useSceneStore.getState().addCustomToken({
      name: "Lobo",
      sizeFeet: 5,
      hpMax: 11,
      disposition: "hostile",
      color: "#ef4444",
    });
    useCombatStore.getState().startEncounterFromActiveScene();
    const enc = useCombatStore.getState().encounter;
    expect(enc.combatants[enc.activeTurnIndex]?.characterId).toBeNull();

    useRoomStore.getState().setDemoRole("player");
    useCombatStore.getState().nextTurn();
    expect(useCombatStore.getState().encounter.activeTurnIndex).toBe(
      enc.activeTurnIndex,
    );

    useRoomStore.getState().setDemoRole("gm");
    useCombatStore.getState().nextTurn();
    expect(useCombatStore.getState().encounter.round).toBe(2);
  });
});
