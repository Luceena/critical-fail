import { describe, expect, it, vi } from "vitest";
import { createThrottledEmitter, REALTIME_DRAG_THROTTLE_MS } from "@/lib/realtime/roomTransport";
import { createDemoCampaignScenes } from "./demoScenes";
import { formatDistance } from "./units";
import {
  calibrateGridFrom3x3Selection,
  canvasPxToFeet,
  computeAreaGeometryFeet,
  feetToCanvasPx,
  getTokenCenterFeet,
  measurePolylineDistanceFeet,
  measureTacticalDistanceFeet,
  measureTokenGapFeet,
  snapFeetToGrid,
  snapTokenDropCenterToGrid,
} from "./grid";

describe("src/engine/grid", () => {
  describe("feetToCanvasPx & canvasPxToFeet", () => {
    it("converte bidirecionalmente entre pés canônicos e pixels com gridSizePx e offsets", () => {
      const grid = { gridSizePx: 60, gridOffsetX: 15, gridOffsetY: 25 };

      const px = feetToCanvasPx({ xFeet: 15, yFeet: 10 }, grid);
      // 15 ft = 3 quad. -> 15 + 3*60 = 195; 10 ft = 2 quad. -> 25 + 2*60 = 145
      expect(px).toEqual({ x: 195, y: 145 });

      const backToFeet = canvasPxToFeet(px, grid);
      expect(backToFeet).toEqual({ xFeet: 15, yFeet: 10 });
    });

    it("lança RangeError se gridSizePx for menor ou igual a zero", () => {
      expect(() =>
        feetToCanvasPx(
          { xFeet: 5, yFeet: 5 },
          { gridSizePx: 0, gridOffsetX: 0, gridOffsetY: 0 },
        ),
      ).toThrow(RangeError);
    });
  });

  describe("snapFeetToGrid (tokens 1x1 a 4x4)", () => {
    it("alinha tokens de 5 ft, 10 ft, 15 ft e 20 ft à grade de 5 ft", () => {
      expect(snapFeetToGrid({ xFeet: 12.1, yFeet: 18.4 }, 5)).toEqual({
        xFeet: 10,
        yFeet: 20,
      });

      // Criatura Grande (10 ft = 2x2): centro fica em +5 ft do canto alinhado
      const snappedLarge = snapFeetToGrid({ xFeet: 21.8, yFeet: 29.1 }, 10);
      expect(snappedLarge).toEqual({ xFeet: 20, yFeet: 30 });
      expect(getTokenCenterFeet(snappedLarge, 10)).toEqual({
        xFeet: 25,
        yFeet: 35,
      });

      // Soltar um token 3x3 (15 ft) no centro (22.5, 22.5) alinha o topo-esquerdo em (15, 15)
      expect(
        snapTokenDropCenterToGrid({ xFeet: 22.5, yFeet: 22.5 }, 15),
      ).toEqual({ xFeet: 15, yFeet: 15 });

      // Token Imenso 4x4 (20 ft)
      expect(snapTokenDropCenterToGrid({ xFeet: 40, yFeet: 40 }, 20)).toEqual({
        xFeet: 30,
        yFeet: 30,
      });
    });
  });

  describe("calibrateGridFrom3x3Selection", () => {
    it("calcula gridSizePx e offsets modulares a partir de uma seleção 3x3 desenhada pelo Mestre", () => {
      const cal = calibrateGridFrom3x3Selection(150, 156, { x: 112, y: 65 });
      // Média: (50 + 52) / 2 = 51 px por quadrado
      expect(cal.gridSizePx).toBe(51);
      expect(cal.gridOffsetX).toBe(112 % 51); // 10
      expect(cal.gridOffsetY).toBe(65 % 51); // 14

      expect(() => calibrateGridFrom3x3Selection(4, 4)).toThrow(RangeError);
    });
  });

  describe("measureTacticalDistanceFeet", () => {
    it("mede distância na grade 5 ft (Chebyshev) e euclidiana integrando com formatDistance", () => {
      const from = { xFeet: 10, yFeet: 10 };
      const to = { xFeet: 25, yFeet: 30 }; // dx=15 (3q), dy=20 (4q)

      const gridDist = measureTacticalDistanceFeet(from, to, "grid_5ft");
      expect(gridDist).toEqual({ distanceFeet: 20, squares: 4 });
      expect(formatDistance(gridDist.distanceFeet, "m")).toBe("6 m");

      // Triângulo 3-4-5: hypot(15, 20) = 25 ft exatos!
      const euclid = measureTacticalDistanceFeet(from, to, "euclidean");
      expect(euclid).toEqual({ distanceFeet: 25, squares: 5 });
      expect(formatDistance(euclid.distanceFeet, "m")).toBe("7,5 m");
    });

    it("mede polilinha com múltiplos waypoints somando os segmentos", () => {
      const points = [
        { xFeet: 0, yFeet: 0 },
        { xFeet: 15, yFeet: 0 },
        { xFeet: 15, yFeet: 10 },
      ];
      expect(measurePolylineDistanceFeet(points, "grid_5ft")).toEqual({
        distanceFeet: 25,
        squares: 5,
      });
      expect(measurePolylineDistanceFeet([{ xFeet: 0, yFeet: 0 }], "grid_5ft")).toEqual({
        distanceFeet: 0,
        squares: 0,
      });
    });

    it("mede distância 3D borda-a-borda considerando elevação dos tokens", () => {
      const a = { xFeet: 10, yFeet: 10 };
      const b = { xFeet: 10, yFeet: 10 };

      // Mesmo x/y, mas b voando a 20 ft acima de a (a ocupa 0..5, b ocupa 20..25 -> gapZ = 15 -> 20 ft)
      expect(measureTokenGapFeet(a, 5, b, 5, "grid_5ft", 0, 20)).toEqual({
        distanceFeet: 20,
        squares: 4,
      });
      // Adjacente vertical (0..5 e 5..10 -> 5 ft)
      expect(measureTokenGapFeet(a, 5, b, 5, "grid_5ft", 0, 5)).toEqual({
        distanceFeet: 5,
        squares: 1,
      });
      // Sobreposto nos 3 eixos -> 0 ft
      expect(measureTokenGapFeet(a, 5, b, 5, "grid_5ft", 0, 0)).toEqual({
        distanceFeet: 0,
        squares: 0,
      });
      // Diagonal 3D euclidiana: gapX=15, gapY=0, gapZ=20 -> hypot=25 + 5 = 30 ft
      expect(
        measureTokenGapFeet(
          { xFeet: 0, yFeet: 0 },
          5,
          { xFeet: 20, yFeet: 0 },
          5,
          "euclidean",
          0,
          25,
        ),
      ).toEqual({ distanceFeet: 30, squares: 6 });
      // Elevação negativa (submerso)
      expect(measureTokenGapFeet(a, 5, b, 5, "grid_5ft", -15, 0)).toEqual({
        distanceFeet: 15,
        squares: 3,
      });
    });
  });

  describe("computeAreaGeometryFeet (Cone, Sphere, Cube, Line, Emanation)", () => {
    it("expande Emanation a partir da borda externa do token (5 ft e 10 ft)", () => {
      // Clériga Média (5 ft) em (20, 20) com Spirit Guardians (Emanation 15 ft) -> área total 35x35 ft
      const medEmanation = computeAreaGeometryFeet({
        kind: "Emanation",
        originFeet: { xFeet: 22.5, yFeet: 22.5 },
        sizeFeet: 15,
        anchorTokenSizeFeet: 5,
        anchorTokenTopLeftFeet: { xFeet: 20, yFeet: 20 },
      });

      expect(medEmanation.kind).toBe("Emanation");
      if (medEmanation.kind === "Emanation") {
        expect(medEmanation.boundsFeet).toEqual({
          xFeet: 5,
          yFeet: 5,
          widthFeet: 35,
          heightFeet: 35,
          cornerRadiusFeet: 15,
        });
      }

      // Dragão Grande (10 ft) em (30, 30) com aura Emanation de 10 ft -> área total 30x30 ft
      const largeEmanation = computeAreaGeometryFeet({
        kind: "Emanation",
        originFeet: { xFeet: 35, yFeet: 35 },
        sizeFeet: 10,
        anchorTokenSizeFeet: 10,
        anchorTokenTopLeftFeet: { xFeet: 30, yFeet: 30 },
      });
      if (largeEmanation.kind === "Emanation") {
        expect(largeEmanation.boundsFeet.widthFeet).toBe(30);
        expect(largeEmanation.boundsFeet.heightFeet).toBe(30);
      }
    });

    it("gera geometrias válidas para Sphere, Cone, Line e Cube", () => {
      const sphere = computeAreaGeometryFeet({
        kind: "Sphere",
        originFeet: { xFeet: 50, yFeet: 50 },
        sizeFeet: 20,
      });
      expect(sphere).toEqual({
        kind: "Sphere",
        centerFeet: { xFeet: 50, yFeet: 50 },
        radiusFeet: 20,
      });

      const cone = computeAreaGeometryFeet({
        kind: "Cone",
        originFeet: { xFeet: 0, yFeet: 0 },
        sizeFeet: 15,
        rotationDeg: 0,
      });
      expect(cone.kind).toBe("Cone");
      if (cone.kind === "Cone") {
        // Origem (0,0) -> extremidade em x=15, y=+7.5 e y=-7.5
        expect(cone.polygonPointsFeet).toEqual([0, 0, 15, 7.5, 15, -7.5]);
      }

      const line = computeAreaGeometryFeet({
        kind: "Line",
        originFeet: { xFeet: 10, yFeet: 10 },
        sizeFeet: 30,
        widthFeet: 5,
        rotationDeg: 0,
      });
      if (line.kind === "Line") {
        expect(line.polygonPointsFeet).toHaveLength(8);
      }

      const cube = computeAreaGeometryFeet({
        kind: "Cube",
        originFeet: { xFeet: 0, yFeet: 0 },
        sizeFeet: 15,
        rotationDeg: 0,
      });
      if (cube.kind === "Cube") {
        expect(cube.polygonPointsFeet).toEqual([
          0, 7.5, 15, 7.5, 15, -7.5, 0, -7.5,
        ]);
      }
    });
  });

  describe("Cenas demo e Throttle de 60ms", () => {
    it("inicializa 2 cenas pré-configuradas com 4 heróis vinculados e 2 inimigos na névoa", () => {
      const scenes = createDemoCampaignScenes("mesa-demo-55e");
      expect(scenes).toHaveLength(2);
      expect(scenes[0]?.fogState.enabled).toBe(true);
      expect(scenes[0]?.tokensState.tokens).toHaveLength(6);
      expect(
        scenes[0]?.tokensState.tokens.filter((t) => Boolean(t.characterId)),
      ).toHaveLength(4);
      expect(
        scenes[0]?.tokensState.tokens.some((t) => t.hiddenFromPlayers === true),
      ).toBe(true);
    });

    it("aplica throttle de 60ms nos eventos efêmeros entregando sempre a posição final", () => {
      vi.useFakeTimers();
      try {
        const sent: number[] = [];
        const emit = createThrottledEmitter<number>(
          (val) => sent.push(val),
          REALTIME_DRAG_THROTTLE_MS,
        );

        vi.setSystemTime(1000);
        emit(1); // Dispara imediatamente
        expect(sent).toEqual([1]);

        vi.advanceTimersByTime(15);
        emit(2);
        vi.advanceTimersByTime(15);
        emit(3);
        // Ainda dentro da janela de 60ms: não enviou intermediários
        expect(sent).toEqual([1]);

        vi.advanceTimersByTime(35);
        // Ao fechar a janela de 60ms, envia o último valor pendente (3)
        expect(sent).toEqual([1, 3]);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
