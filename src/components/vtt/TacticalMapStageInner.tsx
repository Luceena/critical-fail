"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type Konva from "konva";
import type { KonvaEventObject } from "konva/lib/Node";
import {
  Circle,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text,
} from "react-konva";
import {
  CONDITIONS_55E,
  FEET_PER_SQUARE,
  canvasPxToFeet,
  computeAreaGeometryFeet,
  feetDistanceToCanvasPx,
  feetToCanvasPx,
  formatDistance,
  getTokenCenterFeet,
  measureTacticalDistanceFeet,
  projectEncounterForViewer,
  snapFeetToGrid,
  type CanvasPointPx,
  type GridCalibration,
} from "@/engine";
import { resolveMediaAssetUrl } from "@/lib/media";
import {
  dispositionFrameColor,
  initialsOf,
  temperColor,
} from "@/lib/ui/color";
import { useCanvasFonts } from "@/lib/ui/useCanvasFonts";
import {
  isAllowed,
  selectViewedScene,
  useCharacterStore,
  useCombatStore,
  usePreferencesStore,
  useRoomStore,
  useSceneStore,
} from "@/store";
import type {
  PlacedAreaTemplate,
  SceneBackdropTheme,
  TacticalPointFeet,
} from "@/types";
import { MapDrawingsLayer, type ActiveDrawingPreview } from "./MapDrawingsLayer";
import { MovementTrailLayer } from "./MovementTrailLayer";
import { ScenePreviewBanner } from "./ScenePreviewBanner";
import type { CameraTransform } from "./TacticalMapToolbar";
import { TokenElevationRig } from "./TokenElevationRig";

export interface TacticalMapStageInnerProps {
  camera: CameraTransform;
  onCameraChange: (next: CameraTransform) => void;
  polygonVerticesFeet: TacticalPointFeet[];
  onAddPolygonVertex: (pointFeet: TacticalPointFeet) => void;
  onFinishPolygon: () => void;
}

const MIN_SCALE = 0.35;
/** Cores do tema aplicadas ao canvas (Konva não lê CSS). */
const INK = "#0a0806";
const PARCHMENT = "#ece3d0";
const GOLD = "#e2c07a";
const LEGACY_GRID_COLOR = "#334155";
const DEFAULT_GRID_COLOR = "#0a0806";
const MAX_SCALE = 3.0;

/**
 * Reduz um array plano `[x1, y1, x2, y2, ...]` para no máximo `maxPairs`
 * pares uniformemente distribuídos, preservando o primeiro e o último ponto.
 */
function downsampleFlatPoints(
  points: readonly number[],
  maxPairs = 250,
): number[] {
  const pairCount = Math.floor(points.length / 2);
  if (pairCount <= maxPairs) {
    return points.slice(0, pairCount * 2);
  }
  const out: number[] = [];
  for (let i = 0; i < maxPairs; i++) {
    const srcPair =
      i === maxPairs - 1
        ? pairCount - 1
        : Math.round((i * (pairCount - 1)) / (maxPairs - 1));
    out.push(points[srcPair * 2]!, points[srcPair * 2 + 1]!);
  }
  return out;
}

function ProceduralBackdrop({
  theme,
  widthPx,
  heightPx,
  gridSizePx,
}: {
  theme: SceneBackdropTheme;
  widthPx: number;
  heightPx: number;
  gridSizePx: number;
}) {
  const palette = {
    crypt: { base: "#14110e", accent: "#4a4239", detail: "#2c2620" },
    forest: { base: "#0f140c", accent: "#34402a", detail: "#1f2a17" },
    arcane: { base: "#120f18", accent: "#3a3346", detail: "#5b4a86" },
    tavern: { base: "#1a120c", accent: "#5a4330", detail: "#3a2a1c" },
  }[theme];

  return (
    <Group listening={false}>
      <Rect x={0} y={0} width={widthPx} height={heightPx} fill={palette.base} />
      <Rect
        x={gridSizePx}
        y={gridSizePx}
        width={Math.max(0, widthPx - gridSizePx * 2)}
        height={Math.max(0, heightPx - gridSizePx * 2)}
        fill={palette.accent}
        shadowColor="#000000"
        shadowBlur={gridSizePx * 0.8}
        shadowOpacity={0.9}
      />

      {theme === "crypt" && (
        <>
          {/* Pilares do salão da cripta */}
          {[3, 7, 12, 16].map((col) =>
            [3, 10].map((row) => (
              <Circle
                key={`pillar-${col}-${row}`}
                x={col * gridSizePx + gridSizePx / 2}
                y={row * gridSizePx + gridSizePx / 2}
                radius={gridSizePx * 0.38}
                fill="#2c2620"
                stroke="#0d0b09"
                strokeWidth={4}
                shadowColor="#000000"
                shadowBlur={10}
                shadowOpacity={0.7}
              />
            )),
          )}
          {/* Altar ancestral no leste */}
          <Rect
            x={15 * gridSizePx}
            y={5.5 * gridSizePx}
            width={2 * gridSizePx}
            height={3 * gridSizePx}
            fill="#2c2620"
            stroke="#a7843f"
            strokeWidth={2}
            cornerRadius={2}
            shadowColor="#000000"
            shadowBlur={12}
            shadowOpacity={0.7}
          />
        </>
      )}

      {theme === "forest" && (
        <>
          {/* Copas de árvores nas bordas e clareira central */}
          {[
            [2, 2],
            [17, 2],
            [2, 11],
            [17, 11],
            [6, 1],
            [13, 12],
          ].map(([c, r], idx) => (
            <Circle
              key={`tree-${idx}`}
              x={c! * gridSizePx}
              y={r! * gridSizePx}
              radius={gridSizePx * 1.35}
              fill={palette.detail}
              opacity={0.75}
            />
          ))}
          {/* Fogueira no centro (50 ft, 35 ft = 10q, 7q) */}
          <Circle
            x={10 * gridSizePx}
            y={7 * gridSizePx}
            radius={gridSizePx * 0.42}
            fill="#5a2a1f"
            stroke="#d98b2b"
            strokeWidth={2}
            shadowColor="#d98b2b"
            shadowBlur={gridSizePx}
            shadowOpacity={0.8}
          />
        </>
      )}

      {theme === "arcane" && (
        <Circle
          x={widthPx / 2}
          y={heightPx / 2}
          radius={gridSizePx * 3.5}
          stroke="#9a7fd0"
          strokeWidth={2}
          dash={[8, 6]}
          opacity={0.6}
        />
      )}

      <Rect
        x={0}
        y={0}
        width={widthPx}
        height={heightPx}
        stroke="#0d0b09"
        strokeWidth={4}
      />
    </Group>
  );
}

export default function TacticalMapStageInner({
  camera,
  onCameraChange,
  polygonVerticesFeet,
  onAddPolygonVertex,
  onFinishPolygon,
}: TacticalMapStageInnerProps) {
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);
  const self = useRoomStore((state) => state.self);
  const viewerRole = self?.role ?? "player";

  const characters = useCharacterStore((state) => state.characters);
  const openSheet = useCharacterStore((state) => state.openSheet);
  const encounter = useCombatStore((state) => state.encounter);

  const scenes = useSceneStore((state) => state.scenes);
  const activeSceneId = useSceneStore((state) => state.activeSceneId);
  const viewingSceneId = useSceneStore((state) => state.viewingSceneId);
  const ephemeralTokenPositions = useSceneStore(
    (state) => state.ephemeralTokenPositions,
  );
  const remoteRulers = useSceneStore((state) => state.remoteRulers);
  const pings = useSceneStore((state) => state.pings);
  const turnMovementSpentFeet = useSceneStore(
    (state) => state.turnMovementSpentFeet,
  );
  const turnMovementTrails = useSceneStore(
    (state) => state.turnMovementTrails,
  );
  const activeTool = useSceneStore((state) => state.activeTool);
  const selectedTokenId = useSceneStore((state) => state.selectedTokenId);
  const distanceMode = useSceneStore((state) => state.distanceMode);
  const templateDraft = useSceneStore((state) => state.templateDraft);
  const drawingDraft = useSceneStore((state) => state.drawingDraft);
  const fogBrushRadiusFeet = useSceneStore((state) => state.fogBrushRadiusFeet);
  const cameraFocusRequest = useSceneStore((state) => state.cameraFocusRequest);

  const setSelectedTokenId = useSceneStore((state) => state.setSelectedTokenId);
  const previewTokenDrag = useSceneStore((state) => state.previewTokenDrag);
  const commitTokenMove = useSceneStore((state) => state.commitTokenMove);
  const resetTurnMovement = useSceneStore((state) => state.resetTurnMovement);
  const emitLocalRulerMove = useSceneStore((state) => state.emitLocalRulerMove);
  const sendMapPing = useSceneStore((state) => state.sendMapPing);
  const pruneExpiredPings = useSceneStore((state) => state.pruneExpiredPings);
  const placeAreaTemplate = useSceneStore((state) => state.placeAreaTemplate);
  const attachEmanationToToken = useSceneStore(
    (state) => state.attachEmanationToToken,
  );
  const removeAreaTemplate = useSceneStore((state) => state.removeAreaTemplate);
  const applyGridCalibration3x3 = useSceneStore(
    (state) => state.applyGridCalibration3x3,
  );
  const appendFogOperation = useSceneStore((state) => state.appendFogOperation);
  const undoFog = useSceneStore((state) => state.undoFog);
  const redoFog = useSceneStore((state) => state.redoFog);
  const addMapDrawing = useSceneStore((state) => state.addMapDrawing);
  const removeMapDrawing = useSceneStore((state) => state.removeMapDrawing);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handledFocusTickRef = useRef<number>(0);

  const [viewport, setViewport] = useState<{ width: number; height: number }>({
    width: 780,
    height: 460,
  });
  const [spacePressed, setSpacePressed] = useState(false);
  const [panDragStart, setPanDragStart] = useState<{
    pointerX: number;
    pointerY: number;
    camX: number;
    camY: number;
  } | null>(null);

  const [cursorFeet, setCursorFeet] = useState<TacticalPointFeet | null>(null);
  const [localRuler, setLocalRuler] = useState<{
    fromFeet: TacticalPointFeet;
    toFeet: TacticalPointFeet;
  } | null>(null);
  const [rectDragPx, setRectDragPx] = useState<{
    start: CanvasPointPx;
    current: CanvasPointPx;
  } | null>(null);
  const [brushPointsFeet, setBrushPointsFeet] = useState<number[] | null>(null);

  const [mapImageState, setMapImageState] = useState<{
    sourceRef: string;
    img: HTMLImageElement;
  } | null>(null);
  const [tokenAvatarMap, setTokenAvatarMap] = useState<
    Record<string, HTMLImageElement>
  >({});
  const [animNow, setAnimNow] = useState(0);
  const [dragOrigin, setDragOrigin] = useState<{
    tokenId: string;
    topLeftFeet: TacticalPointFeet;
  } | null>(null);
  const [dragWaypointsFeet, setDragWaypointsFeet] = useState<
    TacticalPointFeet[]
  >([]);
  const [drawingPreview, setDrawingPreview] =
    useState<ActiveDrawingPreview>(null);
  const [textInputDraft, setTextInputDraft] = useState<{
    screenX: number;
    screenY: number;
    pointFeet: TacticalPointFeet;
    value: string;
  } | null>(null);
  const fonts = useCanvasFonts();

  const activeScene = selectViewedScene(
    scenes,
    activeSceneId,
    viewingSceneId,
    viewerRole === "gm",
  );

  // Zera o rastro e o saldo de deslocamento quando muda o turno ou rodada
  const turnKey = `${encounter.active}:${encounter.round}:${encounter.activeTurnIndex}`;
  const prevTurnKeyRef = useRef<string>(turnKey);
  useEffect(() => {
    if (prevTurnKeyRef.current !== turnKey) {
      prevTurnKeyRef.current = turnKey;
      resetTurnMovement();
    }
  }, [turnKey, resetTurnMovement]);

  const characterMap = useMemo(() => {
    const map = new Map<string, (typeof characters)[number]>();
    for (const ch of characters) {
      map.set(ch.id, ch);
    }
    return map;
  }, [characters]);

  // Redimensionamento responsivo via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 40 && rect.height > 40) {
        setViewport({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Atalhos de teclado: Espaço (Pan), W/Backspace (Waypoints durante arraste) e Ctrl+Z/Y (Fog)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        if (viewerRole === "gm") {
          e.preventDefault();
          if (e.shiftKey) {
            redoFog();
          } else {
            undoFog();
          }
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        if (viewerRole === "gm") {
          e.preventDefault();
          redoFog();
        }
        return;
      }

      if (e.code === "Space") {
        setSpacePressed(true);
        return;
      }

      if (dragOrigin) {
        if (e.code === "KeyW") {
          e.preventDefault();
          const currentPos =
            ephemeralTokenPositions[dragOrigin.tokenId] ??
            dragOrigin.topLeftFeet;
          setDragWaypointsFeet((prev) => [...prev, currentPos]);
        } else if (e.code === "Backspace") {
          e.preventDefault();
          setDragWaypointsFeet((prev) => prev.slice(0, -1));
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        setSpacePressed(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [dragOrigin, ephemeralTokenPositions, redoFog, undoFog, viewerRole]);

  // Carrega imagem WebP da cena quando `mapImageUrl` muda
  const mapSourceUrl = activeScene?.mapImageUrl ?? null;
  useEffect(() => {
    if (!mapSourceUrl) {
      return;
    }
    let cancelled = false;
    void resolveMediaAssetUrl(mapSourceUrl).then((resolved) => {
      if (!resolved || cancelled) {
        return;
      }
      const img = new window.Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        if (!cancelled) {
          setMapImageState({ sourceRef: mapSourceUrl, img });
        }
      };
      img.src = resolved;
    });
    return () => {
      cancelled = true;
    };
  }, [mapSourceUrl]);

  // Carrega avatares WebP de tokens quando presentes
  const tokensList = useMemo(
    () => activeScene?.tokensState.tokens ?? [],
    [activeScene?.tokensState.tokens],
  );
  useEffect(() => {
    let cancelled = false;
    for (const tok of tokensList) {
      const refUrl = tok.avatarUrl;
      if (!refUrl || tokenAvatarMap[refUrl]) {
        continue;
      }
      void resolveMediaAssetUrl(refUrl).then((resolved) => {
        if (!resolved || cancelled) {
          return;
        }
        const img = new window.Image();
        img.crossOrigin = "anonymous";
        img.onload = () => {
          if (!cancelled) {
            setTokenAvatarMap((prev) => ({ ...prev, [refUrl]: img }));
          }
        };
        img.src = resolved;
      });
    }
    return () => {
      cancelled = true;
    };
  }, [tokensList, tokenAvatarMap]);

  // Loop leve de animação apenas enquanto existirem Pings ativos no mapa
  useEffect(() => {
    if (pings.length === 0) {
      return;
    }
    let rafId = 0;
    const step = () => {
      setAnimNow(Date.now());
      pruneExpiredPings();
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [pings.length, pruneExpiredPings]);

  // Centraliza a câmera no token quando solicitado (`addTokenFromCharacter` ou clique no Turn Order)
  useEffect(() => {
    if (
      !cameraFocusRequest ||
      cameraFocusRequest.tick === handledFocusTickRef.current ||
      !activeScene
    ) {
      return;
    }
    handledFocusTickRef.current = cameraFocusRequest.tick;
    const targetPx = feetToCanvasPx(cameraFocusRequest.pointFeet, {
      gridSizePx: activeScene.gridSizePx,
      gridOffsetX: activeScene.gridOffsetX,
      gridOffsetY: activeScene.gridOffsetY,
    });
    onCameraChange({
      scale: camera.scale,
      x: Math.round(viewport.width / 2 - targetPx.x * camera.scale),
      y: Math.round(viewport.height / 2 - targetPx.y * camera.scale),
    });
  }, [
    activeScene,
    camera.scale,
    cameraFocusRequest,
    onCameraChange,
    viewport.height,
    viewport.width,
  ]);

  if (!activeScene) {
    return null;
  }

  const grid: GridCalibration = {
    gridSizePx: activeScene.gridSizePx,
    gridOffsetX: activeScene.gridOffsetX,
    gridOffsetY: activeScene.gridOffsetY,
  };

  const activeMapImg =
    mapSourceUrl && mapImageState?.sourceRef === mapSourceUrl
      ? mapImageState.img
      : null;

  const mapWidthPx = activeMapImg
    ? activeMapImg.width
    : feetDistanceToCanvasPx(
        activeScene.tokensState.mapWidthFeet ?? 100,
        grid.gridSizePx,
      );
  const mapHeightPx = activeMapImg
    ? activeMapImg.height
    : feetDistanceToCanvasPx(
        activeScene.tokensState.mapHeightFeet ?? 70,
        grid.gridSizePx,
      );

  const getWorldPointerPx = (): CanvasPointPx | null => {
    const stage = stageRef.current;
    const pointer = stage?.getPointerPosition();
    if (!pointer) {
      return null;
    }
    return {
      x: (pointer.x - camera.x) / camera.scale,
      y: (pointer.y - camera.y) / camera.scale,
    };
  };

  const handleWheel = (e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    const pointer = stage?.getPointerPosition();
    if (!pointer) {
      return;
    }

    const scaleBy = 1.1;
    const direction = e.evt.deltaY < 0 ? 1 : -1;
    const nextScale = Math.min(
      MAX_SCALE,
      Math.max(
        MIN_SCALE,
        direction > 0 ? camera.scale * scaleBy : camera.scale / scaleBy,
      ),
    );

    const mousePointTo = {
      x: (pointer.x - camera.x) / camera.scale,
      y: (pointer.y - camera.y) / camera.scale,
    };

    onCameraChange({
      scale: Number(nextScale.toFixed(4)),
      x: pointer.x - mousePointTo.x * nextScale,
      y: pointer.y - mousePointTo.y * nextScale,
    });
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleStageMouseDown = (e: KonvaEventObject<MouseEvent>) => {
    const stage = stageRef.current;
    const pointer = stage?.getPointerPosition();
    const worldPx = getWorldPointerPx();
    if (!pointer || !worldPx) {
      return;
    }
    const pointFeet = canvasPxToFeet(worldPx, grid);

    // Botão do meio, Espaço pressionado ou ferramenta Mão -> Pan
    if (e.evt.button === 1 || spacePressed || activeTool === "pan") {
      setPanDragStart({
        pointerX: pointer.x,
        pointerY: pointer.y,
        camX: camera.x,
        camY: camera.y,
      });
      return;
    }

    // Botão direito durante o arraste de token -> fixa waypoint
    if (e.evt.button === 2 && dragOrigin) {
      const currentPos =
        ephemeralTokenPositions[dragOrigin.tokenId] ?? dragOrigin.topLeftFeet;
      setDragWaypointsFeet((prev) => [...prev, currentPos]);
      return;
    }

    // Botão direito ou ferramenta Régua -> Medição em tempo real
    if (e.evt.button === 2 || activeTool === "ruler") {
      setLocalRuler({ fromFeet: pointFeet, toFeet: pointFeet });
      if (self) {
        emitLocalRulerMove({
          memberId: self.memberId,
          authorName: self.displayName,
          color: self.color,
          fromFeet: pointFeet,
          toFeet: pointFeet,
        });
      }
      return;
    }

    if (e.evt.button !== 0) {
      return;
    }

    // Shift+Clique ou ferramenta Ping -> Ping imediato
    if (e.evt.shiftKey || activeTool === "ping") {
      sendMapPing(pointFeet);
      return;
    }

    // Ferramentas de desenho livre (Mestre e Jogadores)
    if (activeTool === "draw_freehand") {
      setDrawingPreview({
        kind: "freehand",
        color: drawingDraft.color,
        strokeWidthPx: drawingDraft.strokeWidthPx,
        pointsFeet: [pointFeet.xFeet, pointFeet.yFeet],
      });
      return;
    }

    if (activeTool === "draw_arrow") {
      setDrawingPreview({
        kind: "arrow",
        color: drawingDraft.color,
        strokeWidthPx: drawingDraft.strokeWidthPx,
        fromFeet: pointFeet,
        toFeet: pointFeet,
      });
      return;
    }

    if (activeTool === "draw_text") {
      setTextInputDraft({
        screenX: pointer.x,
        screenY: pointer.y,
        pointFeet,
        value: "",
      });
      return;
    }

    if (activeTool === "draw_eraser") {
      return;
    }

    // Ferramenta Template -> posiciona no clique (se clicou no fundo)
    if (activeTool === "template" && e.target === stage) {
      placeAreaTemplate(pointFeet);
      return;
    }

    // Ferramentas exclusivas do Mestre
    if (viewerRole === "gm") {
      if (
        activeTool === "calibrate3x3" ||
        activeTool === "fog_reveal_rect" ||
        activeTool === "fog_cover_rect"
      ) {
        setRectDragPx({ start: worldPx, current: worldPx });
        return;
      }

      if (activeTool === "fog_polygon") {
        onAddPolygonVertex(pointFeet);
        return;
      }

      if (activeTool === "fog_brush") {
        setBrushPointsFeet([pointFeet.xFeet, pointFeet.yFeet]);
        return;
      }
    }

    // Clique simples no vazio limpa seleção e arma Ping por clique longo (550ms)
    if (e.target === stage) {
      setSelectedTokenId(null);
      clearLongPress();
      longPressTimerRef.current = setTimeout(() => {
        sendMapPing(pointFeet);
        longPressTimerRef.current = null;
      }, 550);
    }
  };

  const handleStageMouseMove = () => {
    clearLongPress();
    const stage = stageRef.current;
    const pointer = stage?.getPointerPosition();
    const worldPx = getWorldPointerPx();
    if (!pointer || !worldPx) {
      return;
    }

    if (panDragStart) {
      onCameraChange({
        ...camera,
        x: panDragStart.camX + (pointer.x - panDragStart.pointerX),
        y: panDragStart.camY + (pointer.y - panDragStart.pointerY),
      });
      return;
    }

    const pointFeet = canvasPxToFeet(worldPx, grid);
    setCursorFeet(pointFeet);

    if (localRuler) {
      setLocalRuler((prev) =>
        prev ? { ...prev, toFeet: pointFeet } : null,
      );
      if (self) {
        emitLocalRulerMove({
          memberId: self.memberId,
          authorName: self.displayName,
          color: self.color,
          fromFeet: localRuler.fromFeet,
          toFeet: pointFeet,
        });
      }
      return;
    }

    if (rectDragPx) {
      setRectDragPx((prev) => (prev ? { ...prev, current: worldPx } : null));
      return;
    }

    if (brushPointsFeet) {
      setBrushPointsFeet((prev) =>
        prev ? [...prev, pointFeet.xFeet, pointFeet.yFeet] : null,
      );
      return;
    }

    if (drawingPreview) {
      if (drawingPreview.kind === "freehand") {
        setDrawingPreview((prev) =>
          prev && prev.kind === "freehand"
            ? {
                ...prev,
                pointsFeet: [
                  ...prev.pointsFeet,
                  pointFeet.xFeet,
                  pointFeet.yFeet,
                ],
              }
            : prev,
        );
      } else {
        setDrawingPreview((prev) =>
          prev && prev.kind === "arrow"
            ? { ...prev, toFeet: pointFeet }
            : prev,
        );
      }
    }
  };

  const handleStageMouseUp = () => {
    clearLongPress();

    if (panDragStart) {
      setPanDragStart(null);
      return;
    }

    if (localRuler) {
      setLocalRuler(null);
      emitLocalRulerMove(null);
      return;
    }

    if (rectDragPx && viewerRole === "gm") {
      const minX = Math.min(rectDragPx.start.x, rectDragPx.current.x);
      const minY = Math.min(rectDragPx.start.y, rectDragPx.current.y);
      const wPx = Math.abs(rectDragPx.current.x - rectDragPx.start.x);
      const hPx = Math.abs(rectDragPx.current.y - rectDragPx.start.y);
      setRectDragPx(null);

      if (activeTool === "calibrate3x3") {
        if (wPx >= 16 && hPx >= 16) {
          applyGridCalibration3x3(wPx, hPx, { x: minX, y: minY });
        }
        return;
      }

      if (
        (activeTool === "fog_reveal_rect" || activeTool === "fog_cover_rect") &&
        wPx >= 8 &&
        hPx >= 8
      ) {
        const topLeftFt = canvasPxToFeet({ x: minX, y: minY }, grid);
        const bottomRightFt = canvasPxToFeet(
          { x: minX + wPx, y: minY + hPx },
          grid,
        );
        appendFogOperation({
          id: crypto.randomUUID(),
          mode: activeTool === "fog_reveal_rect" ? "reveal" : "cover",
          shape: "rect",
          xFeet: topLeftFt.xFeet,
          yFeet: topLeftFt.yFeet,
          widthFeet: Math.max(1, bottomRightFt.xFeet - topLeftFt.xFeet),
          heightFeet: Math.max(1, bottomRightFt.yFeet - topLeftFt.yFeet),
        });
      }
      return;
    }

    if (brushPointsFeet && viewerRole === "gm") {
      const stroke = brushPointsFeet;
      setBrushPointsFeet(null);
      if (stroke.length >= 2) {
        appendFogOperation({
          id: crypto.randomUUID(),
          mode: "reveal",
          shape: "brush",
          pointsFeet: stroke.length === 2 ? [...stroke, ...stroke] : stroke,
          radiusFeet: fogBrushRadiusFeet,
        });
      }
      return;
    }

    if (drawingPreview) {
      const finished = drawingPreview;
      setDrawingPreview(null);
      if (finished.kind === "freehand" && finished.pointsFeet.length >= 4) {
        // Limita a 250 pares (500 coords) de forma uniforme para respeitar validação da RPC
        const clamped = downsampleFlatPoints(finished.pointsFeet, 250);
        addMapDrawing({
          kind: "freehand",
          color: finished.color,
          strokeWidthPx: finished.strokeWidthPx,
          pointsFeet: clamped,
        });
      } else if (finished.kind === "arrow") {
        const dist = measureTacticalDistanceFeet(
          finished.fromFeet,
          finished.toFeet,
          "euclidean",
        ).distanceFeet;
        if (dist >= 1) {
          addMapDrawing({
            kind: "arrow",
            color: finished.color,
            strokeWidthPx: finished.strokeWidthPx,
            fromFeet: finished.fromFeet,
            toFeet: finished.toFeet,
          });
        }
      }
    }
  };

  // Linhas da grade (Camada 2)
  const vLines: number[] = [];
  const hLines: number[] = [];
  const startX =
    ((grid.gridOffsetX % grid.gridSizePx) + grid.gridSizePx) % grid.gridSizePx;
  const startY =
    ((grid.gridOffsetY % grid.gridSizePx) + grid.gridSizePx) % grid.gridSizePx;

  for (let x = startX; x <= mapWidthPx; x += grid.gridSizePx) {
    vLines.push(x);
  }
  for (let y = startY; y <= mapHeightPx; y += grid.gridSizePx) {
    hLines.push(y);
  }
  const gridLines = { vLines, hLines };
  const storedGridColor = activeScene.tokensState.gridColor;
  const gridStroke =
    !storedGridColor || storedGridColor === LEGACY_GRID_COLOR
      ? DEFAULT_GRID_COLOR
      : storedGridColor;

  const hiddenTokenIds = new Set(
    tokensList.filter((t) => Boolean(t.hiddenFromPlayers)).map((t) => t.id),
  );
  const projectedEncounter = projectEncounterForViewer(
    encounter,
    viewerRole,
    hiddenTokenIds,
  );
  const activeTurnTokenId = projectedEncounter.activeTokenId;

  // Helper para renderizar um template de área D&D 5.5e
  const renderAreaTemplate = (tpl: PlacedAreaTemplate, isPreview = false) => {
    const attachedTok = tpl.attachedTokenId
      ? tokensList.find((t) => t.id === tpl.attachedTokenId)
      : undefined;
    const liveAttachedTopLeft = attachedTok
      ? (ephemeralTokenPositions[attachedTok.id] ?? attachedTok.position)
      : undefined;

    const geom = computeAreaGeometryFeet({
      kind: tpl.kind,
      originFeet:
        attachedTok && liveAttachedTopLeft
          ? getTokenCenterFeet(liveAttachedTopLeft, attachedTok.sizeFeet)
          : tpl.originFeet,
      sizeFeet: tpl.sizeFeet,
      widthFeet: tpl.widthFeet,
      rotationDeg: tpl.rotationDeg,
      anchorTokenSizeFeet: attachedTok?.sizeFeet ?? FEET_PER_SQUARE,
      anchorTokenTopLeftFeet: liveAttachedTopLeft,
    });

    const alphaFill = isPreview ? `${tpl.color}22` : `${tpl.color}2d`;
    const labelStr = `${tpl.label ?? tpl.kind} (${formatDistance(tpl.sizeFeet, distanceUnit)})`;

    if (geom.kind === "Sphere") {
      const cPx = feetToCanvasPx(geom.centerFeet, grid);
      const rPx = feetDistanceToCanvasPx(geom.radiusFeet, grid.gridSizePx);
      return (
        <Group
          key={tpl.id}
          listening={!isPreview}
          onContextMenu={(ev) => {
            ev.evt.preventDefault();
            if (!isPreview) removeAreaTemplate(tpl.id);
          }}
        >
          <Circle
            x={cPx.x}
            y={cPx.y}
            radius={rPx}
            fill={alphaFill}
            stroke={tpl.color}
            strokeWidth={2}
            dash={[8, 4]}
          />
          <Text
            x={cPx.x - 80}
            y={cPx.y - rPx - 16}
            width={160}
            align="center"
            text={labelStr}
            fontSize={12}
            fontFamily={fonts.display}
            fontStyle="bold"
            fill="#f3dca6"
            shadowColor="#000000"
            shadowBlur={4}
            listening={false}
          />
        </Group>
      );
    }

    if (geom.kind === "Emanation") {
      const topLeftPx = feetToCanvasPx(
        { xFeet: geom.boundsFeet.xFeet, yFeet: geom.boundsFeet.yFeet },
        grid,
      );
      const wPx = feetDistanceToCanvasPx(
        geom.boundsFeet.widthFeet,
        grid.gridSizePx,
      );
      const hPx = feetDistanceToCanvasPx(
        geom.boundsFeet.heightFeet,
        grid.gridSizePx,
      );
      const cornerPx = feetDistanceToCanvasPx(
        geom.boundsFeet.cornerRadiusFeet,
        grid.gridSizePx,
      );

      return (
        <Group
          key={tpl.id}
          listening={!isPreview}
          onContextMenu={(ev) => {
            ev.evt.preventDefault();
            if (!isPreview) removeAreaTemplate(tpl.id);
          }}
        >
          <Rect
            x={topLeftPx.x}
            y={topLeftPx.y}
            width={wPx}
            height={hPx}
            cornerRadius={cornerPx}
            fill={alphaFill}
            stroke={tpl.color}
            strokeWidth={2}
            dash={[6, 4]}
          />
          <Text
            x={topLeftPx.x}
            y={topLeftPx.y - 16}
            width={wPx}
            align="center"
            text={labelStr}
            fontSize={12}
            fontFamily={fonts.display}
            fontStyle="bold"
            fill="#f3dca6"
            shadowColor="#000000"
            shadowBlur={4}
            listening={false}
          />
        </Group>
      );
    }

    const pxPoints: number[] = [];
    for (let i = 0; i < geom.polygonPointsFeet.length; i += 2) {
      const pt = feetToCanvasPx(
        {
          xFeet: geom.polygonPointsFeet[i]!,
          yFeet: geom.polygonPointsFeet[i + 1]!,
        },
        grid,
      );
      pxPoints.push(pt.x, pt.y);
    }

    return (
      <Group
        key={tpl.id}
        listening={!isPreview}
        onContextMenu={(ev) => {
          ev.evt.preventDefault();
          if (!isPreview) removeAreaTemplate(tpl.id);
        }}
      >
        <Line
          points={pxPoints}
          closed
          fill={alphaFill}
          stroke={tpl.color}
          strokeWidth={2}
          dash={[8, 4]}
        />
        {pxPoints.length >= 2 && (
          <Text
            x={pxPoints[0]! - 70}
            y={pxPoints[1]! - 18}
            width={140}
            align="center"
            text={labelStr}
            fontSize={12}
            fontFamily={fonts.display}
            fontStyle="bold"
            fill="#f3dca6"
            shadowColor="#000000"
            shadowBlur={4}
            listening={false}
          />
        )}
      </Group>
    );
  };

  const renderRulerOverlay = (
    key: string,
    fromFeet: TacticalPointFeet,
    toFeet: TacticalPointFeet,
    color: string,
    authorLabel?: string,
  ) => {
    const startPx = feetToCanvasPx(fromFeet, grid);
    const endPx = feetToCanvasPx(toFeet, grid);
    const measured = measureTacticalDistanceFeet(
      fromFeet,
      toFeet,
      distanceMode,
    );
    const midX = (startPx.x + endPx.x) / 2;
    const midY = (startPx.y + endPx.y) / 2;
    const text = `${authorLabel ? `${authorLabel}: ` : ""}${formatDistance(measured.distanceFeet, distanceUnit)} (${measured.squares}q)`;

    return (
      <Group key={key} listening={false}>
        <Line
          points={[startPx.x, startPx.y, endPx.x, endPx.y]}
          stroke={INK}
          strokeWidth={5}
          opacity={0.55}
        />
        <Line
          points={[startPx.x, startPx.y, endPx.x, endPx.y]}
          stroke={color}
          strokeWidth={2.5}
          dash={[10, 6]}
        />
        <Circle x={startPx.x} y={startPx.y} radius={4} fill={color} />
        <Circle
          x={endPx.x}
          y={endPx.y}
          radius={6}
          fill={color}
          stroke={INK}
          strokeWidth={2}
        />
        <Rect
          x={midX - 74}
          y={midY - 30}
          width={148}
          height={24}
          cornerRadius={3}
          fill={PARCHMENT}
          shadowColor="#000000"
          shadowBlur={8}
          shadowOpacity={0.6}
        />
        <Text
          x={midX - 74}
          y={midY - 24}
          width={148}
          align="center"
          text={text}
          fontSize={13}
          fontFamily={fonts.sans}
          fontStyle="bold"
          fill="#1a1410"
        />
      </Group>
    );
  };

  return (
    <div
      ref={containerRef}
      onContextMenu={(e) => e.preventDefault()}
      className="absolute inset-0 overflow-hidden bg-ink"
    >
      <Stage
        ref={stageRef}
        width={viewport.width}
        height={viewport.height}
        x={camera.x}
        y={camera.y}
        scaleX={camera.scale}
        scaleY={camera.scale}
        onWheel={handleWheel}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onMouseUp={handleStageMouseUp}
        onDblClick={() => {
          if (activeTool === "fog_polygon" && polygonVerticesFeet.length >= 3) {
            onFinishPolygon();
          }
        }}
      >
        {/* CAMADA 1: Mapa WebP ou Ambiente Procedural */}
        <Layer listening={false}>
          {activeMapImg ? (
            <KonvaImage
              image={activeMapImg}
              x={0}
              y={0}
              width={mapWidthPx}
              height={mapHeightPx}
            />
          ) : (
            <ProceduralBackdrop
              theme={activeScene.tokensState.backdropTheme ?? "crypt"}
              widthPx={mapWidthPx}
              heightPx={mapHeightPx}
              gridSizePx={grid.gridSizePx}
            />
          )}
        </Layer>

        {/* CAMADA 2: Grade Tática */}
        <Layer
          listening={false}
          opacity={activeScene.tokensState.gridOpacity ?? 0.35}
        >
          {gridLines.vLines.map((x) => (
            <Line
              key={`v-${x}`}
              points={[x, 0, x, mapHeightPx]}
              stroke={gridStroke}
              strokeWidth={1}
            />
          ))}
          {gridLines.hLines.map((y) => (
            <Line
              key={`h-${y}`}
              points={[0, y, mapWidthPx, y]}
              stroke={gridStroke}
              strokeWidth={1}
            />
          ))}
        </Layer>

        {/* CAMADA 3: Áreas 5.5e, Réguas e Pings */}
        <Layer>
          {(activeScene.tokensState.templates ?? []).map((tpl) =>
            renderAreaTemplate(tpl, false),
          )}

          {activeTool === "template" &&
            cursorFeet &&
            renderAreaTemplate(
              {
                id: "draft-preview",
                kind: templateDraft.kind,
                label: templateDraft.label,
                color: templateDraft.color,
                originFeet: cursorFeet,
                sizeFeet: templateDraft.sizeFeet,
                widthFeet: templateDraft.widthFeet,
                rotationDeg: templateDraft.rotationDeg,
              },
              true,
            )}

          {Object.values(remoteRulers).map((r) =>
            renderRulerOverlay(
              `remote-ruler-${r.memberId}`,
              r.fromFeet,
              r.toFeet,
              r.color,
              r.authorName,
            ),
          )}

          {localRuler &&
            renderRulerOverlay(
              "local-ruler",
              localRuler.fromFeet,
              localRuler.toFeet,
              "#e8d9b4",
            )}

          {/* Prévia de movimento: rastro do turno, waypoints e orçamento de deslocamento */}
          <MovementTrailLayer
            tokens={tokensList}
            characterMap={characterMap}
            ephemeralTokenPositions={ephemeralTokenPositions}
            turnMovementSpentFeet={turnMovementSpentFeet}
            turnMovementTrails={turnMovementTrails}
            dragOrigin={dragOrigin}
            dragWaypointsFeet={dragWaypointsFeet}
            grid={grid}
            distanceMode={distanceMode}
            distanceUnit={distanceUnit}
            fontFamily={fonts.sans}
            viewerRole={viewerRole}
          />

          {pings.map((ping) => {
            const elapsed = Math.max(0, animNow - ping.createdAt);
            const progress = Math.min(1, elapsed / 2200);
            const pPx = feetToCanvasPx(ping.pointFeet, grid);
            return (
              <Group key={ping.id} listening={false}>
                <Circle
                  x={pPx.x}
                  y={pPx.y}
                  radius={10 + progress * grid.gridSizePx * 1.4}
                  stroke={ping.color}
                  strokeWidth={3}
                  opacity={1 - progress}
                />
                <Circle
                  x={pPx.x}
                  y={pPx.y}
                  radius={4 + progress * grid.gridSizePx * 0.7}
                  stroke="#f3dca6"
                  strokeWidth={2}
                  opacity={1 - progress}
                />
                <Text
                  x={pPx.x - 60}
                  y={pPx.y + 14}
                  width={120}
                  align="center"
                  text={ping.authorName}
                  fontSize={12}
                  fontFamily={fonts.sans}
                  fontStyle="bold"
                  fill={ping.color}
                  shadowColor="#000000"
                  shadowBlur={4}
                  opacity={1 - progress * 0.8}
                />
              </Group>
            );
          })}
        </Layer>

        {/* CAMADA 4: Desenhos Livres e Anotações (abaixo da Fog of War) */}
        <MapDrawingsLayer
          drawings={activeScene.tokensState.drawings ?? []}
          grid={grid}
          activeTool={activeTool}
          preview={drawingPreview}
          fontFamily={fonts.sans}
          onEraseDrawing={removeMapDrawing}
        />

        {/* CAMADA 5: Tokens Conectados às Fichas */}
        <Layer listening={activeTool === "select" || activeTool === "template"}>
          {tokensList.map((tok) => {
            if (tok.hiddenFromPlayers && viewerRole !== "gm") {
              return null;
            }

            const linkedChar = tok.characterId
              ? characterMap.get(tok.characterId)
              : undefined;
            const name = linkedChar ? linkedChar.sheet.name : tok.name;
            const hpCurrent = linkedChar
              ? linkedChar.sheet.hpCurrent
              : tok.hpCurrent;
            const hpMax = linkedChar ? linkedChar.sheet.hpMax : tok.hpMax;
            const hpTemp = linkedChar ? linkedChar.sheet.hpTemp : tok.hpTemp;
            const exhaustion = linkedChar
              ? linkedChar.sheet.exhaustion
              : tok.exhaustion;
            const isConcentrating = linkedChar
              ? linkedChar.sheet.isConcentrating
              : Boolean(tok.isConcentrating);

            const effectivePosFeet =
              ephemeralTokenPositions[tok.id] ?? tok.position;
            const topLeftPx = feetToCanvasPx(effectivePosFeet, grid);
            const sizePx = feetDistanceToCanvasPx(
              tok.sizeFeet,
              grid.gridSizePx,
            );
            const radiusPx = Math.max(12, sizePx / 2 - 3);
            const isSelected = selectedTokenId === tok.id;
            const isActiveTurn = activeTurnTokenId === tok.id;
            const activeConditions = tok.conditions ?? [];
            const canDrag =
              activeTool === "select" &&
              !spacePressed &&
              isAllowed({ kind: "move_token", token: tok });

            const frameColor = dispositionFrameColor(tok.disposition);
            const discColor = temperColor(tok.color);
            const isDown = hpMax > 0 && hpCurrent <= 0;
            const showHpBar = tok.disposition !== "hostile" || viewerRole === "gm";
            const initialsFontSize = Math.max(12, Math.round(sizePx * 0.28));

            const hpRatio = Math.min(
              1,
              Math.max(0, hpCurrent / Math.max(1, hpMax)),
            );
            const avatarImg = tok.avatarUrl
              ? tokenAvatarMap[tok.avatarUrl]
              : undefined;

            return (
              <Group
                key={tok.id}
                x={topLeftPx.x}
                y={topLeftPx.y}
                opacity={tok.hiddenFromPlayers ? 0.52 : 1}
                draggable={canDrag}
                onClick={(ev) => {
                  ev.cancelBubble = true;
                  if (activeTool === "template") {
                    if (templateDraft.kind === "Emanation") {
                      attachEmanationToToken(
                        tok.id,
                        templateDraft.sizeFeet,
                        templateDraft.label || `Emanation (${name})`,
                        templateDraft.color,
                      );
                    } else {
                      placeAreaTemplate(
                        getTokenCenterFeet(effectivePosFeet, tok.sizeFeet),
                      );
                    }
                    return;
                  }
                  setSelectedTokenId(tok.id);
                }}
                onTap={(ev) => {
                  ev.cancelBubble = true;
                  setSelectedTokenId(tok.id);
                }}
                onDblClick={(ev) => {
                  ev.cancelBubble = true;
                  if (tok.characterId) {
                    openSheet(tok.characterId);
                  }
                }}
                onDblTap={(ev) => {
                  ev.cancelBubble = true;
                  if (tok.characterId) {
                    openSheet(tok.characterId);
                  }
                }}
                onDragStart={() => {
                  setDragOrigin({ tokenId: tok.id, topLeftFeet: tok.position });
                  setDragWaypointsFeet([]);
                }}
                onDragMove={(ev) => {
                  const rawFeet = canvasPxToFeet(
                    { x: ev.target.x(), y: ev.target.y() },
                    grid,
                  );
                  const previewFeet = ev.evt.altKey
                    ? rawFeet
                    : snapFeetToGrid(rawFeet, tok.sizeFeet);
                  if (!ev.evt.altKey) {
                    const snappedPx = feetToCanvasPx(previewFeet, grid);
                    ev.target.position(snappedPx);
                  }
                  previewTokenDrag(tok.id, previewFeet);
                }}
                onDragEnd={(ev) => {
                  const rawFeet = canvasPxToFeet(
                    { x: ev.target.x(), y: ev.target.y() },
                    grid,
                  );
                  commitTokenMove(
                    tok.id,
                    rawFeet,
                    Boolean(ev.evt.altKey),
                    dragWaypointsFeet,
                  );
                  setDragOrigin(null);
                  setDragWaypointsFeet([]);
                }}
              >
                {(() => {
                  const elevationFeet = tok.elevationFeet ?? 0;
                  const isFlying = elevationFeet > 0;
                  return (
                    <TokenElevationRig
                      tokenId={tok.id}
                      elevationFeet={elevationFeet}
                      sizePx={sizePx}
                      radiusPx={radiusPx}
                      floatingChildren={
                        <>
                          {/* Brilho dourado de Turno Ativo */}
                          {isActiveTurn && (
                            <Circle
                              x={sizePx / 2}
                              y={sizePx / 2}
                              radius={radiusPx + 6}
                              fill="rgba(226, 192, 122, 0.14)"
                              stroke={GOLD}
                              strokeWidth={3}
                              shadowColor={GOLD}
                              shadowBlur={18}
                              shadowOpacity={0.9}
                              listening={false}
                            />
                          )}

                          {/* Anel de seleção */}
                          {isSelected && (
                            <Circle
                              x={sizePx / 2}
                              y={sizePx / 2}
                              radius={radiusPx + (isActiveTurn ? 10 : 5)}
                              stroke={PARCHMENT}
                              strokeWidth={2}
                              listening={false}
                            />
                          )}

                          {/* Disco do token (em voo, a sombra real é projetada no solo pelo rig) */}
                          <Circle
                            x={sizePx / 2}
                            y={sizePx / 2}
                            radius={radiusPx}
                            fill={discColor}
                            stroke={INK}
                            strokeWidth={4}
                            shadowColor="#000000"
                            shadowBlur={isFlying ? 6 : 10}
                            shadowOffsetY={isFlying ? 0 : 2}
                            shadowOpacity={isFlying ? 0.25 : 0.75}
                          />

                          {avatarImg ? (
                            <KonvaImage
                              image={avatarImg}
                              x={sizePx / 2 - radiusPx + 3}
                              y={sizePx / 2 - radiusPx + 3}
                              width={(radiusPx - 3) * 2}
                              height={(radiusPx - 3) * 2}
                              cornerRadius={radiusPx}
                              listening={false}
                            />
                          ) : (
                            <Text
                              x={0}
                              y={sizePx / 2 - initialsFontSize / 2 + 1}
                              width={sizePx}
                              align="center"
                              text={initialsOf(name)}
                              fontSize={initialsFontSize}
                              fontFamily={fonts.display}
                              fontStyle="bold"
                              fill={PARCHMENT}
                              shadowColor="#000000"
                              shadowBlur={3}
                              listening={false}
                            />
                          )}

                          {/* Moldura por disposição (tracejada quando oculto) */}
                          <Circle
                            x={sizePx / 2}
                            y={sizePx / 2}
                            radius={radiusPx - 1}
                            stroke={frameColor}
                            strokeWidth={3}
                            dash={tok.hiddenFromPlayers ? [5, 4] : undefined}
                            listening={false}
                          />

                          {/* Caído (0 PV) */}
                          {isDown && (
                            <Group listening={false}>
                              <Circle
                                x={sizePx / 2}
                                y={sizePx / 2}
                                radius={radiusPx}
                                fill="rgba(10, 8, 6, 0.6)"
                              />
                              <Line
                                points={[
                                  sizePx * 0.3,
                                  sizePx * 0.3,
                                  sizePx * 0.7,
                                  sizePx * 0.7,
                                ]}
                                stroke="#c2412d"
                                strokeWidth={3}
                                lineCap="round"
                              />
                              <Line
                                points={[
                                  sizePx * 0.7,
                                  sizePx * 0.3,
                                  sizePx * 0.3,
                                  sizePx * 0.7,
                                ]}
                                stroke="#c2412d"
                                strokeWidth={3}
                                lineCap="round"
                              />
                            </Group>
                          )}

                          {/* Concentração: medalhão dourado no canto superior direito */}
                          {isConcentrating && (
                            <Group x={sizePx - 6} y={6} listening={false}>
                              <Circle
                                radius={8}
                                fill={INK}
                                stroke={GOLD}
                                strokeWidth={1.5}
                              />
                              <Circle
                                radius={3.5}
                                stroke={GOLD}
                                strokeWidth={1.5}
                              />
                            </Group>
                          )}

                          {/* Exaustão */}
                          {exhaustion > 0 && (
                            <Group x={0} y={0} listening={false}>
                              <Rect
                                width={20}
                                height={13}
                                cornerRadius={2}
                                fill="#862c21"
                                stroke={INK}
                                strokeWidth={1}
                              />
                              <Text
                                y={2}
                                width={20}
                                align="center"
                                text={`E${exhaustion}`}
                                fontSize={9}
                                fontFamily={fonts.sans}
                                fontStyle="bold"
                                fill="#fff1ec"
                              />
                            </Group>
                          )}

                          {/* Condições D&D 5.5e (até 3) */}
                          {activeConditions.slice(0, 3).map((cond, cIdx) => {
                            const meta = CONDITIONS_55E[cond.key];
                            return (
                              <Group
                                key={cond.key}
                                x={cIdx * 20}
                                y={sizePx - 13}
                                listening={false}
                              >
                                <Rect
                                  width={19}
                                  height={12}
                                  cornerRadius={2}
                                  fill={meta.color}
                                  stroke={INK}
                                  strokeWidth={1}
                                />
                                <Text
                                  y={2}
                                  width={19}
                                  align="center"
                                  text={meta.shortBadge}
                                  fontSize={8}
                                  fontFamily={fonts.sans}
                                  fontStyle="bold"
                                  fill={INK}
                                />
                              </Group>
                            );
                          })}

                          {/* Badge de Elevação 3D (quando diferente de 0) */}
                          {elevationFeet !== 0 &&
                            (() => {
                              const elevLabel = `${elevationFeet > 0 ? "↑" : "↓"}${formatDistance(Math.abs(elevationFeet), distanceUnit)}`;
                              const pillW = Math.max(
                                38,
                                elevLabel.length * 6.2 + 8,
                              );
                              return (
                                <Group
                                  x={sizePx / 2 - pillW / 2}
                                  y={-14}
                                  listening={false}
                                >
                                  <Rect
                                    width={pillW}
                                    height={13}
                                    cornerRadius={3}
                                    fill="#111b2a"
                                    stroke="#7fb0ff"
                                    strokeWidth={1}
                                  />
                                  <Text
                                    y={2}
                                    width={pillW}
                                    align="center"
                                    text={elevLabel}
                                    fontSize={8.5}
                                    fontFamily={fonts.sans}
                                    fontStyle="bold"
                                    fill="#dbe9ff"
                                  />
                                </Group>
                              );
                            })()}
                        </>
                      }
                      groundChildren={
                        <>
                          {/* Barra de PV sob o token (inimigos: só o Mestre vê) */}
                          {showHpBar && (
                            <Group listening={false}>
                              <Rect
                                x={sizePx * 0.12}
                                y={sizePx + 1}
                                width={sizePx * 0.76}
                                height={5}
                                cornerRadius={1}
                                fill="#2b1712"
                                stroke={INK}
                                strokeWidth={1}
                              />
                              <Rect
                                x={sizePx * 0.12}
                                y={sizePx + 1}
                                width={Math.max(0, sizePx * 0.76 * hpRatio)}
                                height={5}
                                cornerRadius={1}
                                fill={
                                  hpRatio > 0.5
                                    ? "#7aa64e"
                                    : hpRatio > 0.25
                                      ? "#c9902e"
                                      : "#c2412d"
                                }
                              />
                              {hpTemp > 0 && (
                                <Circle
                                  x={sizePx * 0.88 + 4}
                                  y={sizePx + 3.5}
                                  radius={3.5}
                                  fill="#7fb0ff"
                                  stroke={INK}
                                  strokeWidth={1}
                                />
                              )}
                            </Group>
                          )}

                          {/* Placa de Nome */}
                          <Text
                            x={-30}
                            y={sizePx + (showHpBar ? 9 : 4)}
                            width={sizePx + 60}
                            align="center"
                            text={name}
                            fontSize={11}
                            fontFamily={fonts.sans}
                            fontStyle="bold"
                            fill={isActiveTurn ? "#f3dca6" : PARCHMENT}
                            shadowColor="#000000"
                            shadowBlur={4}
                            shadowOpacity={1}
                            listening={false}
                          />
                        </>
                      }
                    />
                  );
                })()}
              </Group>
            );
          })}
        </Layer>

        {/* CAMADA 5: Fog of War (100% opaca para Jogador, 55% translúcida para Mestre) */}
        {activeScene.fogState.enabled && (
          <Layer
            listening={false}
            opacity={viewerRole === "gm" ? 0.55 : 1}
          >
            {(activeScene.fogState.baseState ?? "covered") === "covered" && (
              <Rect
                x={-grid.gridSizePx * 4}
                y={-grid.gridSizePx * 4}
                width={mapWidthPx + grid.gridSizePx * 8}
                height={mapHeightPx + grid.gridSizePx * 8}
                fill="#0a0806"
              />
            )}

            {(activeScene.fogState.operations ?? []).map((op) => {
              const comp =
                op.mode === "reveal" ? "destination-out" : "source-over";
              const paint = op.mode === "reveal" ? "#000000" : "#0a0806";

              if (op.shape === "rect") {
                const p = feetToCanvasPx(
                  { xFeet: op.xFeet, yFeet: op.yFeet },
                  grid,
                );
                const w = feetDistanceToCanvasPx(op.widthFeet, grid.gridSizePx);
                const h = feetDistanceToCanvasPx(
                  op.heightFeet,
                  grid.gridSizePx,
                );
                return (
                  <Rect
                    key={op.id}
                    x={p.x}
                    y={p.y}
                    width={w}
                    height={h}
                    fill={paint}
                    globalCompositeOperation={comp}
                  />
                );
              }

              if (op.shape === "polygon") {
                const pts: number[] = [];
                for (let i = 0; i < op.pointsFeet.length; i += 2) {
                  const pt = feetToCanvasPx(
                    {
                      xFeet: op.pointsFeet[i]!,
                      yFeet: op.pointsFeet[i + 1]!,
                    },
                    grid,
                  );
                  pts.push(pt.x, pt.y);
                }
                return (
                  <Line
                    key={op.id}
                    points={pts}
                    closed
                    fill={paint}
                    globalCompositeOperation={comp}
                  />
                );
              }

              const pts: number[] = [];
              for (let i = 0; i < op.pointsFeet.length; i += 2) {
                const pt = feetToCanvasPx(
                  {
                    xFeet: op.pointsFeet[i]!,
                    yFeet: op.pointsFeet[i + 1]!,
                  },
                  grid,
                );
                pts.push(pt.x, pt.y);
              }
              const rPx = feetDistanceToCanvasPx(
                op.radiusFeet,
                grid.gridSizePx,
              );
              return (
                <Line
                  key={op.id}
                  points={pts}
                  stroke={paint}
                  strokeWidth={rPx * 2}
                  lineCap="round"
                  lineJoin="round"
                  globalCompositeOperation={comp}
                />
              );
            })}
          </Layer>
        )}

        {/* Camada Auxiliar de Pré-visualização de Ferramentas do Mestre */}
        <Layer listening={false}>
          {rectDragPx && (
            <Group>
              <Rect
                x={Math.min(rectDragPx.start.x, rectDragPx.current.x)}
                y={Math.min(rectDragPx.start.y, rectDragPx.current.y)}
                width={Math.abs(rectDragPx.current.x - rectDragPx.start.x)}
                height={Math.abs(rectDragPx.current.y - rectDragPx.start.y)}
                stroke={activeTool === "calibrate3x3" ? "#38bdf8" : "#c084fc"}
                fill={
                  activeTool === "calibrate3x3"
                    ? "rgba(56, 189, 248, 0.14)"
                    : "rgba(192, 132, 252, 0.16)"
                }
                strokeWidth={2}
                dash={[6, 4]}
              />
              {/* Subdivisão visual 3x3 durante calibração */}
              {activeTool === "calibrate3x3" &&
                [1, 2].map((step) => {
                  const rx = Math.min(rectDragPx.start.x, rectDragPx.current.x);
                  const ry = Math.min(rectDragPx.start.y, rectDragPx.current.y);
                  const rw = Math.abs(
                    rectDragPx.current.x - rectDragPx.start.x,
                  );
                  const rh = Math.abs(
                    rectDragPx.current.y - rectDragPx.start.y,
                  );
                  return (
                    <Group key={`cal-sub-${step}`}>
                      <Line
                        points={[
                          rx + (rw * step) / 3,
                          ry,
                          rx + (rw * step) / 3,
                          ry + rh,
                        ]}
                        stroke="#38bdf8"
                        strokeWidth={1}
                        dash={[4, 3]}
                      />
                      <Line
                        points={[
                          rx,
                          ry + (rh * step) / 3,
                          rx + rw,
                          ry + (rh * step) / 3,
                        ]}
                        stroke="#38bdf8"
                        strokeWidth={1}
                        dash={[4, 3]}
                      />
                    </Group>
                  );
                })}
            </Group>
          )}

          {/* Prévia de Polígono de Névoa */}
          {polygonVerticesFeet.length > 0 && (
            <Line
              points={polygonVerticesFeet.flatMap((pt) => {
                const p = feetToCanvasPx(pt, grid);
                return [p.x, p.y];
              })}
              stroke="#c084fc"
              strokeWidth={2}
              dash={[5, 3]}
            />
          )}

          {/* Prévia de Pincel Circular */}
          {activeTool === "fog_brush" && cursorFeet && (
            <Circle
              x={feetToCanvasPx(cursorFeet, grid).x}
              y={feetToCanvasPx(cursorFeet, grid).y}
              radius={feetDistanceToCanvasPx(
                fogBrushRadiusFeet,
                grid.gridSizePx,
              )}
              stroke="#c084fc"
              strokeWidth={1.5}
              dash={[4, 4]}
            />
          )}

          {brushPointsFeet && brushPointsFeet.length >= 2 && (
            <Line
              points={(() => {
                const out: number[] = [];
                for (let i = 0; i < brushPointsFeet.length; i += 2) {
                  const pt = feetToCanvasPx(
                    {
                      xFeet: brushPointsFeet[i]!,
                      yFeet: brushPointsFeet[i + 1]!,
                    },
                    grid,
                  );
                  out.push(pt.x, pt.y);
                }
                return out;
              })()}
              stroke="rgba(192, 132, 252, 0.35)"
              strokeWidth={
                feetDistanceToCanvasPx(fogBrushRadiusFeet, grid.gridSizePx) * 2
              }
              lineCap="round"
              lineJoin="round"
            />
          )}
        </Layer>
      </Stage>

      <ScenePreviewBanner />

      {/* Campo inline para ferramenta de Texto livre no mapa */}
      {textInputDraft && (
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            const trimmed = textInputDraft.value.trim();
            if (trimmed) {
              addMapDrawing({
                kind: "text",
                color: drawingDraft.color,
                positionFeet: textInputDraft.pointFeet,
                text: trimmed,
                fontSizePx: 14 + drawingDraft.strokeWidthPx,
              });
            }
            setTextInputDraft(null);
          }}
          style={{
            left: Math.min(Math.max(12, textInputDraft.screenX), viewport.width - 210),
            top: Math.min(Math.max(12, textInputDraft.screenY - 16), viewport.height - 44),
          }}
          className="frame pointer-events-auto absolute z-40 flex items-center gap-1 border-amber-400/60 p-1.5"
        >
          <input
            type="text"
            autoFocus
            maxLength={120}
            value={textInputDraft.value}
            onChange={(ev) =>
              setTextInputDraft((prev) =>
                prev ? { ...prev, value: ev.target.value } : null,
              )
            }
            onKeyDown={(ev) => {
              if (ev.key === "Escape") {
                setTextInputDraft(null);
              }
            }}
            placeholder="Rótulo no mapa..."
            className="w-40 bg-transparent px-1.5 py-0.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            className="cursor-pointer rounded bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-slate-950"
          >
            OK
          </button>
        </form>
      )}
    </div>
  );
}
