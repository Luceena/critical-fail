import { beforeEach, describe, expect, it } from "vitest";
import { useCharacterStore } from "./useCharacterStore";
import { useCombatStore } from "./useCombatStore";
import { useRoomStore } from "./useRoomStore";
import { selectViewedScene, useSceneStore } from "./useSceneStore";

describe("Mapa Tático — Desenhos, Fog Undo/Redo, Prévia de Cena, Waypoints e Elevação", () => {
  const campaignId = "teste-mapa-tatico";

  beforeEach(() => {
    useRoomStore.getState().joinRoom(campaignId);
    useRoomStore.getState().setDemoRole("gm");
    useCharacterStore.getState().initCampaignCharacters(campaignId);
    useSceneStore.getState().initCampaignScenes(campaignId);
    useCombatStore.getState().initCampaignCombat(campaignId);
  });

  it("empilha histórico de Fog of War por cena e executa undo/redo corretamente", () => {
    const scene = useSceneStore.getState().createScene("Caverna")!;
    useSceneStore.getState().coverAllFog();
    expect(
      useSceneStore.getState().scenes.find((s) => s.id === scene.id)?.fogState
        .operations,
    ).toHaveLength(0);

    useSceneStore.getState().appendFogOperation({
      id: "op-1",
      mode: "reveal",
      shape: "rect",
      xFeet: 10,
      yFeet: 10,
      widthFeet: 20,
      heightFeet: 20,
    });
    useSceneStore.getState().appendFogOperation({
      id: "op-2",
      mode: "reveal",
      shape: "brush",
      pointsFeet: [15, 15, 25, 25],
      radiusFeet: 15,
    });

    let current = useSceneStore
      .getState()
      .scenes.find((s) => s.id === scene.id)!;
    expect(current.fogState.operations).toHaveLength(2);
    expect(useSceneStore.getState().fogUndoStacks[scene.id]).toHaveLength(3);

    useSceneStore.getState().undoFog();
    current = useSceneStore.getState().scenes.find((s) => s.id === scene.id)!;
    expect(current.fogState.operations).toHaveLength(1);
    expect(useSceneStore.getState().fogRedoStacks[scene.id]).toHaveLength(1);

    useSceneStore.getState().redoFog();
    current = useSceneStore.getState().scenes.find((s) => s.id === scene.id)!;
    expect(current.fogState.operations).toHaveLength(2);

    // Nova operação limpa a pilha de redo
    useSceneStore.getState().undoFog();
    useSceneStore.getState().appendFogOperation({
      id: "op-3",
      mode: "cover",
      shape: "rect",
      xFeet: 0,
      yFeet: 0,
      widthFeet: 10,
      heightFeet: 10,
    });
    expect(useSceneStore.getState().fogRedoStacks[scene.id]).toHaveLength(0);
  });

  it("permite ao Mestre pré-visualizar outra cena sem mover os jogadores até clicar em ativar", () => {
    const initialActiveId = useSceneStore.getState().activeSceneId!;
    const secondScene = useSceneStore.getState().createScene("Torre")!;
    // createScene ativa a cena recém-criada; voltamos à primeira como cena publicada
    useSceneStore.getState().activateScene(initialActiveId);
    expect(useSceneStore.getState().activeSceneId).toBe(initialActiveId);
    expect(useSceneStore.getState().viewingSceneId).toBeNull();

    // Mestre entra em pré-visualização da segunda cena
    useSceneStore.getState().previewScene(secondScene.id);
    expect(useSceneStore.getState().activeSceneId).toBe(initialActiveId);
    expect(useSceneStore.getState().viewingSceneId).toBe(secondScene.id);

    const state = useSceneStore.getState();
    expect(
      selectViewedScene(
        state.scenes,
        state.activeSceneId,
        state.viewingSceneId,
        true,
      )?.id,
    ).toBe(secondScene.id);
    expect(
      selectViewedScene(
        state.scenes,
        state.activeSceneId,
        state.viewingSceneId,
        false,
      )?.id,
    ).toBe(initialActiveId);

    // Publicar a cena limpa viewingSceneId e atualiza activeSceneId
    useSceneStore.getState().activateScene(secondScene.id);
    expect(useSceneStore.getState().activeSceneId).toBe(secondScene.id);
    expect(useSceneStore.getState().viewingSceneId).toBeNull();
  });

  it("mantém régua e ping isolados quando o Mestre está pré-visualizando outra cena", async () => {
    const initialActiveId = useSceneStore.getState().activeSceneId!;
    const secondScene = useSceneStore.getState().createScene("Masmorra")!;
    useSceneStore.getState().activateScene(initialActiveId);
    useSceneStore.getState().previewScene(secondScene.id);

    // Ping durante prévia aparece localmente, sem vazar na cena ativa para outros pares
    useSceneStore.getState().sendMapPing({ xFeet: 25, yFeet: 25 });
    expect(useSceneStore.getState().pings).toHaveLength(1);

    // Régua efêmera durante prévia não quebra nem propaga para a cena ativa
    useSceneStore.getState().emitLocalRulerMove({
      memberId: "gm",
      authorName: "Mestre",
      color: "#f59e0b",
      fromFeet: { xFeet: 0, yFeet: 0 },
      toFeet: { xFeet: 15, yFeet: 0 },
    });
    expect(useSceneStore.getState().viewingSceneId).toBe(secondScene.id);

    // Eventos remotos vindos da cena publicada (initialActiveId) não vazam na prévia
    const peerChannel = new BroadcastChannel(`tabletop-vtt:room:${campaignId}`);
    try {
      peerChannel.postMessage({
        type: "map:ping",
        senderId: "peer-jogador",
        sceneId: initialActiveId,
        ping: {
          id: "ping-remoto-1",
          authorId: "peer-jogador",
          authorName: "Lyra",
          color: "#38bdf8",
          pointFeet: { xFeet: 10, yFeet: 10 },
          createdAt: Date.now(),
        },
      });
      peerChannel.postMessage({
        type: "ruler:move",
        senderId: "peer-jogador",
        sceneId: initialActiveId,
        ruler: {
          memberId: "peer-jogador",
          authorName: "Lyra",
          color: "#38bdf8",
          fromFeet: { xFeet: 5, yFeet: 5 },
          toFeet: { xFeet: 20, yFeet: 5 },
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 25));

      expect(
        useSceneStore.getState().pings.some((p) => p.id === "ping-remoto-1"),
      ).toBe(false);
      expect(
        useSceneStore.getState().remoteRulers["peer-jogador"],
      ).toBeUndefined();

      // Ao voltar para a cena publicada, limpa pings locais da prévia e aceita eventos da cena ativa
      useSceneStore.getState().returnToActiveScene();
      expect(useSceneStore.getState().viewingSceneId).toBeNull();
      expect(useSceneStore.getState().pings).toHaveLength(0);

      peerChannel.postMessage({
        type: "map:ping",
        senderId: "peer-jogador",
        sceneId: initialActiveId,
        ping: {
          id: "ping-remoto-2",
          authorId: "peer-jogador",
          authorName: "Lyra",
          color: "#38bdf8",
          pointFeet: { xFeet: 15, yFeet: 15 },
          createdAt: Date.now(),
        },
      });
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(
        useSceneStore.getState().pings.some((p) => p.id === "ping-remoto-2"),
      ).toBe(true);

      // Se a cena em prévia for apagada remotamente, viewingSceneId volta para null
      useSceneStore.getState().previewScene(secondScene.id);
      expect(useSceneStore.getState().viewingSceneId).toBe(secondScene.id);
      peerChannel.postMessage({
        type: "scene:delete",
        senderId: "outro-gm",
        sceneId: secondScene.id,
      });
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(useSceneStore.getState().viewingSceneId).toBeNull();
    } finally {
      peerChannel.close();
    }
  });

  it("adiciona desenhos livres e respeita autoria ao apagar", () => {
    const scene = useSceneStore.getState().createScene("Arena Desenho")!;
    useRoomStore.getState().setDemoRole("player");
    const playerMemberId = useRoomStore.getState().self!.memberId;

    useSceneStore.getState().addMapDrawing({
      kind: "arrow",
      color: "#ef4444",
      strokeWidthPx: 4,
      fromFeet: { xFeet: 10, yFeet: 10 },
      toFeet: { xFeet: 30, yFeet: 10 },
    });

    const afterAdd = useSceneStore
      .getState()
      .scenes.find((s) => s.id === scene.id)!;
    expect(afterAdd.tokensState.drawings).toHaveLength(1);
    const createdId = afterAdd.tokensState.drawings![0]!.id;
    expect(afterAdd.tokensState.drawings![0]!.authorMemberId).toBe(
      playerMemberId,
    );

    // Outro jogador não consegue apagar desenho alheio
    useRoomStore.setState((prev) => ({
      ...prev,
      self: prev.self ? { ...prev.self, memberId: "outro-jogador" } : null,
    }));
    useSceneStore.getState().removeMapDrawing(createdId);
    expect(
      useSceneStore.getState().scenes.find((s) => s.id === scene.id)
        ?.tokensState.drawings,
    ).toHaveLength(1);

    // Mestre pode apagar qualquer desenho ou limpar tudo
    useRoomStore.getState().setDemoRole("gm");
    useSceneStore.getState().removeMapDrawing(createdId);
    expect(
      useSceneStore.getState().scenes.find((s) => s.id === scene.id)
        ?.tokensState.drawings,
    ).toHaveLength(0);

    useSceneStore.getState().addMapDrawing({
      kind: "text",
      color: "#ece3d0",
      positionFeet: { xFeet: 20, yFeet: 20 },
      text: "Armadilha",
    });
    expect(
      useSceneStore.getState().scenes.find((s) => s.id === scene.id)
        ?.tokensState.drawings,
    ).toHaveLength(1);
    useSceneStore.getState().clearMapDrawings();
    expect(
      useSceneStore.getState().scenes.find((s) => s.id === scene.id)
        ?.tokensState.drawings,
    ).toHaveLength(0);
  });

  it("ajusta elevação 3D dentro do limite permitido e acumula movimento com waypoints", () => {
    const scene = useSceneStore.getState().createScene("Ponte")!;
    const fighter = useCharacterStore
      .getState()
      .characters.find((c) => c.sheet.classKey === "fighter")!;
    const tok = useSceneStore
      .getState()
      .addTokenFromCharacter(fighter, { xFeet: 0, yFeet: 0 })!;

    useSceneStore.getState().setTokenElevation(tok.id, 999);
    let updatedTok = useSceneStore
      .getState()
      .scenes.find((s) => s.id === scene.id)!
      .tokensState.tokens.find((t) => t.id === tok.id)!;
    expect(updatedTok.elevationFeet).toBe(500);

    useSceneStore.getState().setTokenElevation(tok.id, 15);
    updatedTok = useSceneStore
      .getState()
      .scenes.find((s) => s.id === scene.id)!
      .tokensState.tokens.find((t) => t.id === tok.id)!;
    expect(updatedTok.elevationFeet).toBe(15);

    // Move com 1 waypoint: (0,0) -> (15,0) -> (15,10) = 25 ft
    useSceneStore
      .getState()
      .commitTokenMove(tok.id, { xFeet: 15, yFeet: 10 }, false, [
        { xFeet: 15, yFeet: 0 },
      ]);
    expect(useSceneStore.getState().turnMovementSpentFeet[tok.id]).toBe(25);
    expect(useSceneStore.getState().turnMovementTrails[tok.id]).toHaveLength(3);

    // Novo movimento no mesmo turno soma no orçamento
    useSceneStore
      .getState()
      .commitTokenMove(tok.id, { xFeet: 20, yFeet: 10 }, false);
    expect(useSceneStore.getState().turnMovementSpentFeet[tok.id]).toBe(30);

    useSceneStore.getState().resetTurnMovement();
    expect(useSceneStore.getState().turnMovementSpentFeet).toEqual({});
    expect(useSceneStore.getState().turnMovementTrails).toEqual({});
  });
});
