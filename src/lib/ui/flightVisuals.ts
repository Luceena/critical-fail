export type ElevationVisualMode = "ground" | "flying" | "submerged";

export interface FlightVisualMetrics {
  mode: ElevationVisualMode;
  /** Razão normalizada `0..1` da altitude absoluta (escala logarítmica suave até ~60+ ft). */
  altitudeRatio: number;
  /** Deslocamento vertical para cima (px) aplicado ao corpo do token em voo. */
  liftPx: number;
  /** Centro Y (px) da sombra projetada no piso da célula. */
  shadowCenterY: number;
  /** Raio horizontal (px) da sombra oval no chão (encolhe e difunde conforme sobe). */
  shadowRadiusX: number;
  /** Raio vertical (px) da sombra oval no chão. */
  shadowRadiusY: number;
  /** Opacidade base da sombra projetada no chão. */
  shadowOpacity: number;
  /** Desfoque (`shadowBlur`) da sombra no chão. */
  shadowBlur: number;
  /** Amplitude (px) da oscilação senoidal de flutuação (`hover`). */
  bobAmplitudePx: number;
  /** Velocidade angular (°/s) das correntes de vento ao redor do token. */
  windSpinDegPerSec: number;
}

/**
 * Calcula parâmetros visuais 2.5D (elevação, sombra projetada no chão e vento)
 * a partir de `elevationFeet` canônico e das dimensões do token em pixels.
 */
export function computeFlightVisualMetrics(
  elevationFeet: number,
  sizePx: number,
  radiusPx: number,
): FlightVisualMetrics {
  if (!Number.isFinite(elevationFeet) || elevationFeet === 0) {
    return {
      mode: "ground",
      altitudeRatio: 0,
      liftPx: 0,
      shadowCenterY: sizePx * 0.5,
      shadowRadiusX: radiusPx,
      shadowRadiusY: radiusPx,
      shadowOpacity: 0,
      shadowBlur: 0,
      bobAmplitudePx: 0,
      windSpinDegPerSec: 0,
    };
  }

  const absFeet = Math.abs(elevationFeet);
  // Escala logarítmica: +5 ft já destaca do chão (~0.27), +20 ft (~0.62), +60 ft+ satura em 1.0
  const altitudeRatio = Math.min(
    1,
    Math.log1p(absFeet / 5) / Math.log1p(12),
  );

  if (elevationFeet < 0) {
    return {
      mode: "submerged",
      altitudeRatio,
      liftPx: 0,
      shadowCenterY: sizePx * 0.5,
      shadowRadiusX: radiusPx * 0.92,
      shadowRadiusY: radiusPx * 0.92,
      shadowOpacity: 0.45 + 0.2 * altitudeRatio,
      shadowBlur: 6,
      bobAmplitudePx: 1.2,
      windSpinDegPerSec: 28,
    };
  }

  // Escala proporcional ao tamanho base sem fugir da célula tática em tokens gigantes
  const baseLiftUnit = Math.min(sizePx, 64);
  const liftPx = Math.round(
    (baseLiftUnit * 0.2 + baseLiftUnit * 0.28 * altitudeRatio) * 10,
  ) / 10;

  return {
    mode: "flying",
    altitudeRatio,
    liftPx,
    shadowCenterY: sizePx * 0.78,
    shadowRadiusX: Math.max(8, radiusPx * (0.82 - 0.26 * altitudeRatio)),
    shadowRadiusY: Math.max(4, radiusPx * (0.32 - 0.09 * altitudeRatio)),
    shadowOpacity: Number((0.56 - 0.24 * altitudeRatio).toFixed(3)),
    shadowBlur: Math.round(8 + 12 * altitudeRatio),
    bobAmplitudePx: Number((2.1 + 1.3 * altitudeRatio).toFixed(2)),
    windSpinDegPerSec: Math.round(64 + 44 * altitudeRatio),
  };
}

/**
 * Gera pontos `[x0, y0, x1, y1, ...]` de um arco circular suave centrado em `(0, 0)`
 * para desenhar filetes de vento com pontas arredondadas (`lineCap="round"`).
 */
export function buildWindArcPoints(
  radius: number,
  startDeg: number,
  sweepDeg: number,
  segments = 6,
  ellipseRatioY = 1,
): number[] {
  const count = Math.max(2, segments);
  const pts: number[] = [];
  for (let i = 0; i <= count; i++) {
    const deg = startDeg + (sweepDeg * i) / count;
    const rad = (deg * Math.PI) / 180;
    pts.push(
      Number((Math.cos(rad) * radius).toFixed(2)),
      Number((Math.sin(rad) * radius * ellipseRatioY).toFixed(2)),
    );
  }
  return pts;
}
