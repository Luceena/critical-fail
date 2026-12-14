"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import Konva from "konva";
import { Circle, Ellipse, Group, Line } from "react-konva";
import {
  buildWindArcPoints,
  computeFlightVisualMetrics,
} from "@/lib/ui/flightVisuals";

interface TokenElevationRigProps {
  tokenId: string;
  elevationFeet: number;
  sizePx: number;
  radiusPx: number;
  /** Elementos visuais que sobem junto com o token em voo (disco, anéis, badges). */
  floatingChildren: ReactNode;
  /** Elementos que permanecem ancorados na base da célula (barra de PV e nome). */
  groundChildren: ReactNode;
}

function phaseOffsetFromId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return ((hash >>> 0) % 628) / 100; // 0 .. ~2π rad
}

/**
 * Rig 2.5D de elevação para tokens no Konva:
 * - `0 ft`: renderização plana sem nós extras nem loop de animação (custo zero).
 * - `> 0 ft` (Voo / Levitação): sombra oval projetada no chão da célula, linha de prumo,
 *   redemoinho de vento no solo, corpo elevado com flutuação senoidal e filetes de vento
 *   orbitando o token via `Konva.Animation` (zero re-renders do React).
 * - `< 0 ft` (Fosso / Submerso): ondulações concêntricas de profundidade na célula.
 */
export function TokenElevationRig({
  tokenId,
  elevationFeet,
  sizePx,
  radiusPx,
  floatingChildren,
  groundChildren,
}: TokenElevationRigProps) {
  const metrics = useMemo(
    () => computeFlightVisualMetrics(elevationFeet, sizePx, radiusPx),
    [elevationFeet, sizePx, radiusPx],
  );
  const phaseRad = useMemo(() => phaseOffsetFromId(tokenId), [tokenId]);

  const liftedGroupRef = useRef<Konva.Group | null>(null);
  const outerWindRef = useRef<Konva.Group | null>(null);
  const innerWindRef = useRef<Konva.Group | null>(null);
  const groundWindRef = useRef<Konva.Group | null>(null);
  const shadowCoreRef = useRef<Konva.Ellipse | null>(null);
  const submergedRingRef = useRef<Konva.Circle | null>(null);

  // Geometria pré-calculada dos filetes de vento com pontas suaves
  const windArcs = useMemo(() => {
    if (metrics.mode !== "flying") {
      return null;
    }
    const outerR = radiusPx + 5.5;
    const innerR = radiusPx + 2.5;
    const groundR = Math.max(10, metrics.shadowRadiusX * 1.18);
    return {
      outerA: buildWindArcPoints(outerR, -20, 74, 7),
      outerB: buildWindArcPoints(outerR, 160, 74, 7),
      innerA: buildWindArcPoints(innerR, 48, 54, 6),
      innerB: buildWindArcPoints(innerR, 228, 54, 6),
      groundA: buildWindArcPoints(groundR, 10, 82, 6, 0.38),
      groundB: buildWindArcPoints(groundR, 190, 82, 6, 0.38),
    };
  }, [metrics.mode, metrics.shadowRadiusX, radiusPx]);

  useEffect(() => {
    if (metrics.mode === "ground") {
      return;
    }
    if (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const hostNode = liftedGroupRef.current ?? submergedRingRef.current;
    const layer = hostNode?.getLayer();
    if (!layer) {
      return;
    }

    const anim = new Konva.Animation((frame) => {
      if (!frame) return;
      const tSec = frame.time / 1000;

      if (metrics.mode === "flying") {
        const wave = Math.sin(tSec * 2.35 + phaseRad);
        const bobY = wave * metrics.bobAmplitudePx;

        if (liftedGroupRef.current) {
          liftedGroupRef.current.y(-metrics.liftPx + bobY);
        }
        // Quando o token sobe na oscilação, a sombra no chão encolhe e clareia levemente
        if (shadowCoreRef.current) {
          const scale = 1 + (bobY / Math.max(1, metrics.bobAmplitudePx)) * 0.08;
          shadowCoreRef.current.scaleX(scale);
          shadowCoreRef.current.scaleY(scale);
          shadowCoreRef.current.opacity(
            Math.max(0.14, metrics.shadowOpacity + wave * 0.05),
          );
        }
        const baseRot = (tSec * metrics.windSpinDegPerSec + phaseRad * 40) % 360;
        if (outerWindRef.current) {
          outerWindRef.current.rotation(baseRot);
        }
        if (innerWindRef.current) {
          innerWindRef.current.rotation((-baseRot * 1.35) % 360);
        }
        if (groundWindRef.current) {
          groundWindRef.current.rotation((baseRot * 0.85) % 360);
        }
      } else if (metrics.mode === "submerged" && submergedRingRef.current) {
        const pulse = 0.5 + 0.5 * Math.sin(tSec * 2.1 + phaseRad);
        const s = 0.96 + pulse * 0.1;
        submergedRingRef.current.scaleX(s);
        submergedRingRef.current.scaleY(s);
        submergedRingRef.current.opacity(0.28 + pulse * 0.24);
      }
    }, layer);

    anim.start();
    return () => {
      anim.stop();
    };
  }, [
    metrics.bobAmplitudePx,
    metrics.liftPx,
    metrics.mode,
    metrics.shadowOpacity,
    metrics.windSpinDegPerSec,
    phaseRad,
  ]);

  if (metrics.mode === "ground") {
    return (
      <>
        {floatingChildren}
        {groundChildren}
      </>
    );
  }

  if (metrics.mode === "submerged") {
    return (
      <>
        <Circle
          ref={submergedRingRef}
          x={sizePx / 2}
          y={sizePx / 2}
          radius={radiusPx + 4}
          stroke="rgba(56, 189, 248, 0.45)"
          strokeWidth={1.8}
          dash={[5, 4]}
          listening={false}
        />
        {floatingChildren}
        {/* Vinheta escura de profundidade sobre o disco */}
        <Circle
          x={sizePx / 2}
          y={sizePx / 2}
          radius={radiusPx - 2}
          fill="rgba(8, 20, 34, 0.28)"
          stroke="rgba(56, 189, 248, 0.35)"
          strokeWidth={1.5}
          listening={false}
        />
        {groundChildren}
      </>
    );
  }

  const centerX = sizePx / 2;
  const centerY = sizePx / 2;
  const plumbTopY = Math.max(
    centerY - metrics.liftPx + radiusPx - 2,
    centerY - metrics.liftPx,
  );

  return (
    <>
      {/* Hitbox invisível na célula do chão para facilitar seleção/arraste pela base */}
      <Circle
        x={centerX}
        y={centerY}
        radius={radiusPx}
        fill="rgba(0,0,0,0.001)"
      />

      {/* Marca sutil da célula ocupada no solo */}
      <Ellipse
        x={centerX}
        y={metrics.shadowCenterY}
        radiusX={Math.max(10, radiusPx * 0.86)}
        radiusY={Math.max(5, radiusPx * 0.36)}
        stroke="rgba(127, 176, 255, 0.28)"
        strokeWidth={1}
        dash={[4, 4]}
        listening={false}
      />

      {/* Sombra oval projetada no chão da masmorra */}
      <Ellipse
        ref={shadowCoreRef}
        x={centerX}
        y={metrics.shadowCenterY}
        radiusX={metrics.shadowRadiusX}
        radiusY={metrics.shadowRadiusY}
        fill="#050403"
        opacity={metrics.shadowOpacity}
        shadowColor="#000000"
        shadowBlur={metrics.shadowBlur}
        shadowOpacity={0.9}
        listening={false}
      />

      {/* Redemoinho de vento rasante no solo ao redor da sombra */}
      {windArcs && (
        <Group
          ref={groundWindRef}
          x={centerX}
          y={metrics.shadowCenterY}
          listening={false}
        >
          <Line
            points={windArcs.groundA}
            stroke="rgba(186, 230, 253, 0.34)"
            strokeWidth={1.4}
            tension={0.4}
            lineCap="round"
          />
          <Line
            points={windArcs.groundB}
            stroke="rgba(236, 227, 208, 0.22)"
            strokeWidth={1.2}
            tension={0.4}
            lineCap="round"
          />
        </Group>
      )}

      {/* Linha de prumo ligando a sombra no chão ao corpo suspenso */}
      {metrics.shadowCenterY > plumbTopY + 2 && (
        <Line
          points={[centerX, plumbTopY, centerX, metrics.shadowCenterY]}
          stroke="rgba(156, 194, 255, 0.38)"
          strokeWidth={1.2}
          dash={[3, 3]}
          lineCap="round"
          listening={false}
        />
      )}

      {/* Barra de PV e Placa de Nome permanecem ancoradas na base da célula */}
      {groundChildren}

      {/* Corpo suspenso do token + correntes de vento */}
      <Group ref={liftedGroupRef} y={-metrics.liftPx}>
        {/* Halo atmosférico suave sob o token em voo */}
        <Circle
          x={centerX}
          y={centerY}
          radius={radiusPx + 3}
          fill="rgba(127, 176, 255, 0.08)"
          listening={false}
        />

        {floatingChildren}

        {/* Filetes de vento orbitando o token */}
        {windArcs && (
          <>
            <Group
              ref={outerWindRef}
              x={centerX}
              y={centerY}
              listening={false}
            >
              <Line
                points={windArcs.outerA}
                stroke="rgba(186, 230, 253, 0.58)"
                strokeWidth={2}
                tension={0.42}
                lineCap="round"
                shadowColor="#7fb0ff"
                shadowBlur={6}
                shadowOpacity={0.55}
              />
              <Line
                points={windArcs.outerB}
                stroke="rgba(186, 230, 253, 0.44)"
                strokeWidth={1.8}
                tension={0.42}
                lineCap="round"
              />
            </Group>
            <Group
              ref={innerWindRef}
              x={centerX}
              y={centerY}
              listening={false}
            >
              <Line
                points={windArcs.innerA}
                stroke="rgba(243, 220, 166, 0.38)"
                strokeWidth={1.4}
                tension={0.42}
                lineCap="round"
              />
              <Line
                points={windArcs.innerB}
                stroke="rgba(236, 227, 208, 0.3)"
                strokeWidth={1.3}
                tension={0.42}
                lineCap="round"
              />
            </Group>
          </>
        )}
      </Group>
    </>
  );
}
