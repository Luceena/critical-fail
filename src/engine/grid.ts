import type { TacticalPointFeet } from "@/types/vtt";
import { FEET_PER_SQUARE } from "./units";

export interface CanvasPointPx {
  x: number;
  y: number;
}

export interface GridCalibration {
  gridSizePx: number;
  gridOffsetX: number;
  gridOffsetY: number;
}

export type DistanceMeasurementMode = "grid_5ft" | "euclidean";

export interface TacticalDistanceMeasurement {
  distanceFeet: number;
  squares: number;
}

export type AreaShapeKind = "Cone" | "Sphere" | "Cube" | "Line" | "Emanation";

export interface AreaShapeSpec {
  kind: AreaShapeKind;
  originFeet: TacticalPointFeet;
  /** Raio (`Sphere`/`Emanation`), Comprimento (`Cone`/`Line`) ou Lado (`Cube`) em pés canônicos. */
  sizeFeet: number;
  /** Largura em pés para `Line` (padrão `5 ft`). */
  widthFeet?: number;
  /** Direção/rotação em graus (`0` = direita/leste, `90` = baixo/sul). */
  rotationDeg?: number;
  /** Tamanho do token de origem em pés para `Emanation` (padrão `5 ft`). */
  anchorTokenSizeFeet?: number;
  /** Canto superior esquerdo do token de origem para `Emanation`, se ancorado a um token. */
  anchorTokenTopLeftFeet?: TacticalPointFeet;
}

export interface EmanationBoundsFeet {
  xFeet: number;
  yFeet: number;
  widthFeet: number;
  heightFeet: number;
  cornerRadiusFeet: number;
}

export type ComputedAreaGeometryFeet =
  | {
      kind: "Sphere";
      centerFeet: TacticalPointFeet;
      radiusFeet: number;
    }
  | {
      kind: "Emanation";
      boundsFeet: EmanationBoundsFeet;
      tokenSizeFeet: number;
      radiusFeet: number;
    }
  | {
      kind: "Cone" | "Cube" | "Line";
      /** Lista plana `[x1, y1, x2, y2, ...]` em pés canônicos. */
      polygonPointsFeet: number[];
    };

function normalizeCoord(value: number): number {
  const rounded = Number(value.toFixed(6));
  return Object.is(rounded, -0) ? 0 : rounded;
}

function assertPositiveGridSize(gridSizePx: number): void {
  if (!Number.isFinite(gridSizePx) || gridSizePx <= 0) {
    throw new RangeError(
      `gridSizePx deve ser maior que zero (recebido: ${String(gridSizePx)}).`,
    );
  }
}

/**
 * Converte uma distância escalar em `feet` para pixels no canvas considerando `gridSizePx`.
 */
export function feetDistanceToCanvasPx(
  feet: number,
  gridSizePx: number,
): number {
  assertPositiveGridSize(gridSizePx);
  return normalizeCoord((feet / FEET_PER_SQUARE) * gridSizePx);
}

/**
 * Converte uma distância escalar em pixels do canvas para `feet` canônicos.
 */
export function canvasPxDistanceToFeet(
  px: number,
  gridSizePx: number,
): number {
  assertPositiveGridSize(gridSizePx);
  return normalizeCoord((px / gridSizePx) * FEET_PER_SQUARE);
}

/**
 * Converte uma coordenada espacial canônica (`feet`) para pixels no canvas (`x`, `y`),
 * respeitando `gridSizePx`, `gridOffsetX` e `gridOffsetY`.
 */
export function feetToCanvasPx(
  pointFeet: TacticalPointFeet,
  grid: GridCalibration,
): CanvasPointPx {
  assertPositiveGridSize(grid.gridSizePx);
  return {
    x: normalizeCoord(
      grid.gridOffsetX + (pointFeet.xFeet / FEET_PER_SQUARE) * grid.gridSizePx,
    ),
    y: normalizeCoord(
      grid.gridOffsetY + (pointFeet.yFeet / FEET_PER_SQUARE) * grid.gridSizePx,
    ),
  };
}

/**
 * Converte uma coordenada em pixels do canvas (`x`, `y`) para `feet` canônicos,
 * descontando `gridOffsetX`, `gridOffsetY` e escalando por `gridSizePx`.
 */
export function canvasPxToFeet(
  pointPx: CanvasPointPx,
  grid: GridCalibration,
): TacticalPointFeet {
  assertPositiveGridSize(grid.gridSizePx);
  return {
    xFeet: normalizeCoord(
      ((pointPx.x - grid.gridOffsetX) / grid.gridSizePx) * FEET_PER_SQUARE,
    ),
    yFeet: normalizeCoord(
      ((pointPx.y - grid.gridOffsetY) / grid.gridSizePx) * FEET_PER_SQUARE,
    ),
  };
}

/**
 * Normaliza o tamanho de um token para múltiplos válidos da grade D&D (`5`, `10`, `15` ou `20 ft`).
 */
export function normalizeTokenSizeFeet(sizeFeet: number): number {
  if (sizeFeet <= 5) return 5;
  if (sizeFeet <= 10) return 10;
  if (sizeFeet <= 15) return 15;
  return 20;
}

/**
 * Alinha a posição superior-esquerda (`pointFeet`) de um token de `sizeFeet` (`5`, `10`, `15`, `20 ft`)
 * à interseção mais próxima da grade de `5 ft`.
 */
export function snapFeetToGrid(
  pointFeet: TacticalPointFeet,
  sizeFeet = FEET_PER_SQUARE,
): TacticalPointFeet {
  // Valida o tamanho (1x1 até 4x4 ocupam interseções inteiras de 5 ft a partir do canto superior-esquerdo)
  const validSize = normalizeTokenSizeFeet(sizeFeet);
  void validSize;
  return {
    xFeet: normalizeCoord(
      Math.round(pointFeet.xFeet / FEET_PER_SQUARE) * FEET_PER_SQUARE,
    ),
    yFeet: normalizeCoord(
      Math.round(pointFeet.yFeet / FEET_PER_SQUARE) * FEET_PER_SQUARE,
    ),
  };
}

/**
 * Dado um ponto onde o cursor soltou o centro de um token de `sizeFeet`,
 * calcula o canto superior-esquerdo alinhado à grade de `5 ft`.
 */
export function snapTokenDropCenterToGrid(
  centerFeet: TacticalPointFeet,
  sizeFeet = FEET_PER_SQUARE,
): TacticalPointFeet {
  const validSize = normalizeTokenSizeFeet(sizeFeet);
  const rawTopLeft: TacticalPointFeet = {
    xFeet: centerFeet.xFeet - validSize / 2,
    yFeet: centerFeet.yFeet - validSize / 2,
  };
  return snapFeetToGrid(rawTopLeft, validSize);
}

/**
 * Obtém o centro geométrico em `feet` de um token posicionado em `topLeftFeet` com `sizeFeet`.
 */
export function getTokenCenterFeet(
  topLeftFeet: TacticalPointFeet,
  sizeFeet: number,
): TacticalPointFeet {
  return {
    xFeet: normalizeCoord(topLeftFeet.xFeet + sizeFeet / 2),
    yFeet: normalizeCoord(topLeftFeet.yFeet + sizeFeet / 2),
  };
}

/**
 * Calcula a calibração ideal da grade (`gridSizePx`, `gridOffsetX`, `gridOffsetY`)
 * a partir de um retângulo correspondente a 3x3 quadrados desenhado pelo Mestre sobre a arte do mapa.
 */
export function calibrateGridFrom3x3Selection(
  widthPx: number,
  heightPx: number,
  selectionTopLeftPx?: CanvasPointPx,
): GridCalibration {
  const absWidth = Math.abs(widthPx);
  const absHeight = Math.abs(heightPx);

  if (!Number.isFinite(absWidth) || !Number.isFinite(absHeight) || absWidth < 12 || absHeight < 12) {
    throw new RangeError(
      "A seleção 3x3 é pequena demais para calibrar a grade (mínimo 12x12 pixels).",
    );
  }

  const avgCellPx = (absWidth / 3 + absHeight / 3) / 2;
  const gridSizePx = Math.min(256, Math.max(16, Math.round(avgCellPx)));

  if (!selectionTopLeftPx) {
    return {
      gridSizePx,
      gridOffsetX: 0,
      gridOffsetY: 0,
    };
  }

  const modX =
    ((Math.round(selectionTopLeftPx.x) % gridSizePx) + gridSizePx) % gridSizePx;
  const modY =
    ((Math.round(selectionTopLeftPx.y) % gridSizePx) + gridSizePx) % gridSizePx;

  return {
    gridSizePx,
    gridOffsetX: normalizeCoord(modX),
    gridOffsetY: normalizeCoord(modY),
  };
}

/**
 * Mede a distância tática em `feet` e quadrados entre dois pontos:
 * - `'grid_5ft'`: métrica Chebyshev padrão do D&D 5.5e (arredondada ao incremento de `5 ft` mais próximo).
 * - `'euclidean'`: distância euclidiana real `hypot(dx, dy)`.
 */
export function measureTacticalDistanceFeet(
  fromFeet: TacticalPointFeet,
  toFeet: TacticalPointFeet,
  mode: DistanceMeasurementMode = "grid_5ft",
): TacticalDistanceMeasurement {
  const dx = Math.abs(toFeet.xFeet - fromFeet.xFeet);
  const dy = Math.abs(toFeet.yFeet - fromFeet.yFeet);

  if (mode === "grid_5ft") {
    const chebyshevFeet = Math.max(dx, dy);
    const snappedFeet =
      Math.round(chebyshevFeet / FEET_PER_SQUARE) * FEET_PER_SQUARE;
    const distanceFeet = normalizeCoord(snappedFeet);
    return {
      distanceFeet,
      squares: normalizeCoord(distanceFeet / FEET_PER_SQUARE),
    };
  }

  const rawEuclidean = Math.hypot(dx, dy);
  const distanceFeet = Number(rawEuclidean.toFixed(2));
  return {
    distanceFeet,
    squares: Number((distanceFeet / FEET_PER_SQUARE).toFixed(2)),
  };
}

/**
 * Calcula a geometria vetorial em `feet` para as 5 áreas de efeito do D&D 5.5e:
 * `Cone`, `Sphere`, `Cube`, `Line` e `Emanation` (ancorada à borda externa de um token).
 */
export function computeAreaGeometryFeet(
  spec: AreaShapeSpec,
): ComputedAreaGeometryFeet {
  const radiusOrSize = Math.max(FEET_PER_SQUARE, spec.sizeFeet);
  const rad = ((spec.rotationDeg ?? 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  switch (spec.kind) {
    case "Sphere": {
      return {
        kind: "Sphere",
        centerFeet: { ...spec.originFeet },
        radiusFeet: radiusOrSize,
      };
    }

    case "Emanation": {
      const tokenSize = normalizeTokenSizeFeet(
        spec.anchorTokenSizeFeet ?? FEET_PER_SQUARE,
      );
      const topLeft = spec.anchorTokenTopLeftFeet ?? {
        xFeet: spec.originFeet.xFeet - tokenSize / 2,
        yFeet: spec.originFeet.yFeet - tokenSize / 2,
      };

      return {
        kind: "Emanation",
        tokenSizeFeet: tokenSize,
        radiusFeet: radiusOrSize,
        boundsFeet: {
          xFeet: normalizeCoord(topLeft.xFeet - radiusOrSize),
          yFeet: normalizeCoord(topLeft.yFeet - radiusOrSize),
          widthFeet: normalizeCoord(tokenSize + radiusOrSize * 2),
          heightFeet: normalizeCoord(tokenSize + radiusOrSize * 2),
          cornerRadiusFeet: radiusOrSize,
        },
      };
    }

    case "Cone": {
      // No D&D 5.5e, a largura final de um Cone a distância L da origem é igual a L.
      const halfWidth = radiusOrSize / 2;
      const ox = spec.originFeet.xFeet;
      const oy = spec.originFeet.yFeet;
      const endCenterX = ox + cos * radiusOrSize;
      const endCenterY = oy + sin * radiusOrSize;

      const leftX = normalizeCoord(endCenterX - sin * halfWidth);
      const leftY = normalizeCoord(endCenterY + cos * halfWidth);
      const rightX = normalizeCoord(endCenterX + sin * halfWidth);
      const rightY = normalizeCoord(endCenterY - cos * halfWidth);

      return {
        kind: "Cone",
        polygonPointsFeet: [
          normalizeCoord(ox),
          normalizeCoord(oy),
          leftX,
          leftY,
          rightX,
          rightY,
        ],
      };
    }

    case "Line": {
      const width = Math.max(
        FEET_PER_SQUARE,
        spec.widthFeet ?? FEET_PER_SQUARE,
      );
      const halfW = width / 2;
      const ox = spec.originFeet.xFeet;
      const oy = spec.originFeet.yFeet;
      const ex = ox + cos * radiusOrSize;
      const ey = oy + sin * radiusOrSize;

      return {
        kind: "Line",
        polygonPointsFeet: [
          normalizeCoord(ox - sin * halfW),
          normalizeCoord(oy + cos * halfW),
          normalizeCoord(ex - sin * halfW),
          normalizeCoord(ey + cos * halfW),
          normalizeCoord(ex + sin * halfW),
          normalizeCoord(ey - cos * halfW),
          normalizeCoord(ox + sin * halfW),
          normalizeCoord(oy - cos * halfW),
        ],
      };
    }

    case "Cube": {
      // Ponto de origem no centro de uma das faces projetando-se `sizeFeet` na direção escolhida
      const halfSide = radiusOrSize / 2;
      const ox = spec.originFeet.xFeet;
      const oy = spec.originFeet.yFeet;
      const ex = ox + cos * radiusOrSize;
      const ey = oy + sin * radiusOrSize;

      return {
        kind: "Cube",
        polygonPointsFeet: [
          normalizeCoord(ox - sin * halfSide),
          normalizeCoord(oy + cos * halfSide),
          normalizeCoord(ex - sin * halfSide),
          normalizeCoord(ey + cos * halfSide),
          normalizeCoord(ex + sin * halfSide),
          normalizeCoord(ey - cos * halfSide),
          normalizeCoord(ox + sin * halfSide),
          normalizeCoord(oy - cos * halfSide),
        ],
      };
    }
  }
}

/**
 * Distância tática 3D entre duas criaturas considerando o espaço cúbico que cada token ocupa
 * (borda a borda, como no D&D 5.5e): tokens adjacentes ficam a `5 ft`; sobrepostos nos 3 eixos a `0 ft`.
 * Em `'grid_5ft'` usa Chebyshev sobre os quadrados ocupados; em `'euclidean'` usa a menor
 * distância entre as bordas somada a `5 ft`.
 */
export function measureTokenGapFeet(
  aTopLeftFeet: TacticalPointFeet,
  aSizeFeet: number,
  bTopLeftFeet: TacticalPointFeet,
  bSizeFeet: number,
  mode: DistanceMeasurementMode = "grid_5ft",
  aElevationFeet = 0,
  bElevationFeet = 0,
): TacticalDistanceMeasurement {
  const gapX = Math.max(
    0,
    bTopLeftFeet.xFeet - (aTopLeftFeet.xFeet + aSizeFeet),
    aTopLeftFeet.xFeet - (bTopLeftFeet.xFeet + bSizeFeet),
  );
  const gapY = Math.max(
    0,
    bTopLeftFeet.yFeet - (aTopLeftFeet.yFeet + aSizeFeet),
    aTopLeftFeet.yFeet - (bTopLeftFeet.yFeet + bSizeFeet),
  );
  const gapZ = Math.max(
    0,
    bElevationFeet - (aElevationFeet + aSizeFeet),
    aElevationFeet - (bElevationFeet + bSizeFeet),
  );

  const overlapX =
    aTopLeftFeet.xFeet < bTopLeftFeet.xFeet + bSizeFeet &&
    bTopLeftFeet.xFeet < aTopLeftFeet.xFeet + aSizeFeet;
  const overlapY =
    aTopLeftFeet.yFeet < bTopLeftFeet.yFeet + bSizeFeet &&
    bTopLeftFeet.yFeet < aTopLeftFeet.yFeet + aSizeFeet;
  const overlapZ =
    aElevationFeet < bElevationFeet + bSizeFeet &&
    bElevationFeet < aElevationFeet + aSizeFeet;
  if (overlapX && overlapY && overlapZ) {
    return { distanceFeet: 0, squares: 0 };
  }

  if (mode === "grid_5ft") {
    const gapFeet =
      Math.round(Math.max(gapX, gapY, gapZ) / FEET_PER_SQUARE) *
      FEET_PER_SQUARE;
    const distanceFeet = normalizeCoord(gapFeet + FEET_PER_SQUARE);
    return {
      distanceFeet,
      squares: normalizeCoord(distanceFeet / FEET_PER_SQUARE),
    };
  }

  const distanceFeet = Number(
    (Math.hypot(gapX, gapY, gapZ) + FEET_PER_SQUARE).toFixed(2),
  );
  return {
    distanceFeet,
    squares: Number((distanceFeet / FEET_PER_SQUARE).toFixed(2)),
  };
}

/**
 * Soma a distância total ao longo de uma polilinha de pontos (ex.: trajeto com waypoints).
 */
export function measurePolylineDistanceFeet(
  pointsFeet: readonly TacticalPointFeet[],
  mode: DistanceMeasurementMode = "grid_5ft",
): TacticalDistanceMeasurement {
  if (pointsFeet.length < 2) {
    return { distanceFeet: 0, squares: 0 };
  }
  let totalFeet = 0;
  for (let i = 0; i < pointsFeet.length - 1; i++) {
    const from = pointsFeet[i];
    const to = pointsFeet[i + 1];
    if (!from || !to) continue;
    totalFeet += measureTacticalDistanceFeet(from, to, mode).distanceFeet;
  }
  const distanceFeet =
    mode === "grid_5ft"
      ? normalizeCoord(totalFeet)
      : Number(totalFeet.toFixed(2));
  const squares =
    mode === "grid_5ft"
      ? normalizeCoord(distanceFeet / FEET_PER_SQUARE)
      : Number((distanceFeet / FEET_PER_SQUARE).toFixed(2));
  return { distanceFeet, squares };
}
