"use client";

import { Circle, Group, Line, Rect, Text } from "react-konva";
import {
  feetDistanceToCanvasPx,
  feetToCanvasPx,
  formatDistance,
  getEffectiveSpeedFeet,
  getTokenCenterFeet,
  measurePolylineDistanceFeet,
  type DistanceMeasurementMode,
  type GridCalibration,
} from "@/engine";
import type {
  CampaignCharacter,
  DistanceUnit,
  SceneToken,
  TacticalPointFeet,
} from "@/types";

const INK = "#0a0806";
const PARCHMENT = "#ece3d0";

interface MovementTrailLayerProps {
  tokens: readonly SceneToken[];
  characterMap: ReadonlyMap<string, CampaignCharacter>;
  ephemeralTokenPositions: Readonly<Record<string, TacticalPointFeet>>;
  turnMovementSpentFeet: Readonly<Record<string, number>>;
  turnMovementTrails: Readonly<Record<string, TacticalPointFeet[]>>;
  dragOrigin: {
    tokenId: string;
    topLeftFeet: TacticalPointFeet;
  } | null;
  dragWaypointsFeet: readonly TacticalPointFeet[];
  grid: GridCalibration;
  distanceMode: DistanceMeasurementMode;
  distanceUnit: DistanceUnit;
  fontFamily: string;
  viewerRole: "gm" | "player";
}

/**
 * Renderiza os rastros de movimento do turno atual e a prévia com waypoints e
 * orçamento de deslocamento durante o arraste de um token.
 */
export function MovementTrailLayer({
  tokens,
  characterMap,
  ephemeralTokenPositions,
  turnMovementSpentFeet,
  turnMovementTrails,
  dragOrigin,
  dragWaypointsFeet,
  grid,
  distanceMode,
  distanceUnit,
  fontFamily,
  viewerRole,
}: MovementTrailLayerProps) {
  const tokenMap = new Map(tokens.map((t) => [t.id, t]));

  const draggedTok = dragOrigin ? tokenMap.get(dragOrigin.tokenId) : undefined;

  return (
    <Group listening={false}>
      {/* Rastro já percorrido no turno atual */}
      {Object.entries(turnMovementTrails).map(([tokenId, trail]) => {
        if (trail.length < 2) {
          return null;
        }
        const tok = tokenMap.get(tokenId);
        if (!tok || (tok.hiddenFromPlayers && viewerRole !== "gm")) {
          return null;
        }
        const pointsPx = trail.flatMap((pt) => {
          const px = feetToCanvasPx(pt, grid);
          return [px.x, px.y];
        });
        return (
          <Group key={`trail-${tokenId}`}>
            <Line
              points={pointsPx}
              stroke="#e2c07a"
              strokeWidth={2}
              dash={[4, 6]}
              opacity={0.4}
            />
            {trail.slice(0, -1).map((pt, idx) => {
              const px = feetToCanvasPx(pt, grid);
              return (
                <Circle
                  key={`trail-node-${tokenId}-${idx}`}
                  x={px.x}
                  y={px.y}
                  radius={3}
                  fill="#e2c07a"
                  opacity={0.45}
                />
              );
            })}
          </Group>
        );
      })}

      {/* Prévia ativa durante o arraste com suporte a waypoints */}
      {dragOrigin && draggedTok && (() => {
        const currentTopLeft =
          ephemeralTokenPositions[draggedTok.id] ?? draggedTok.position;
        const fromCenter = getTokenCenterFeet(
          dragOrigin.topLeftFeet,
          draggedTok.sizeFeet,
        );
        const waypointCenters = dragWaypointsFeet.map((wp) =>
          getTokenCenterFeet(wp, draggedTok.sizeFeet),
        );
        const toCenter = getTokenCenterFeet(
          currentTopLeft,
          draggedTok.sizeFeet,
        );
        const polyline = [fromCenter, ...waypointCenters, toCenter];
        const moved = measurePolylineDistanceFeet(polyline, distanceMode);
        const previouslySpent = turnMovementSpentFeet[draggedTok.id] ?? 0;

        if (moved.distanceFeet <= 0 && dragWaypointsFeet.length === 0) {
          return null;
        }

        const totalTurnMoved = Number(
          (previouslySpent + moved.distanceFeet).toFixed(2),
        );

        const linked = draggedTok.characterId
          ? characterMap.get(draggedTok.characterId)
          : undefined;
        const speedFeet = linked
          ? getEffectiveSpeedFeet(
              linked.sheet.speedFeet,
              linked.sheet.exhaustion,
              0,
              draggedTok.conditions,
            )
          : null;
        const exceeds = speedFeet !== null && totalTurnMoved > speedFeet;
        const tone = exceeds ? "#e0806b" : "#e8d9b4";

        const labelMain =
          speedFeet === null
            ? previouslySpent > 0
              ? `${formatDistance(moved.distanceFeet, distanceUnit)} · turno ${formatDistance(totalTurnMoved, distanceUnit)}`
              : formatDistance(moved.distanceFeet, distanceUnit)
            : exceeds
              ? `${formatDistance(totalTurnMoved, distanceUnit)} / ${formatDistance(speedFeet, distanceUnit)} · excede ${formatDistance(totalTurnMoved - speedFeet, distanceUnit)}`
              : `${formatDistance(totalTurnMoved, distanceUnit)} / ${formatDistance(speedFeet, distanceUnit)} · restam ${formatDistance(speedFeet - totalTurnMoved, distanceUnit)}`;

        const fromPx = feetToCanvasPx(fromCenter, grid);
        const toPx = feetToCanvasPx(toCenter, grid);
        const polylinePx = polyline.flatMap((pt) => {
          const px = feetToCanvasPx(pt, grid);
          return [px.x, px.y];
        });
        const ghostRadius = Math.max(
          12,
          feetDistanceToCanvasPx(draggedTok.sizeFeet, grid.gridSizePx) / 2 - 3,
        );
        const midX = (fromPx.x + toPx.x) / 2;
        const midY = (fromPx.y + toPx.y) / 2;
        const labelW = Math.max(150, labelMain.length * 6.8 + 24);

        return (
          <Group>
            <Circle
              x={fromPx.x}
              y={fromPx.y}
              radius={ghostRadius}
              stroke={tone}
              strokeWidth={2}
              dash={[5, 4]}
              opacity={0.7}
            />
            <Line
              points={polylinePx}
              stroke={INK}
              strokeWidth={5}
              opacity={0.5}
              lineCap="round"
              lineJoin="round"
            />
            <Line
              points={polylinePx}
              stroke={tone}
              strokeWidth={2.5}
              dash={[10, 6]}
              lineCap="round"
              lineJoin="round"
            />
            {waypointCenters.map((wp, idx) => {
              const wpPx = feetToCanvasPx(wp, grid);
              return (
                <Circle
                  key={`drag-wp-${idx}`}
                  x={wpPx.x}
                  y={wpPx.y}
                  radius={5}
                  fill={tone}
                  stroke={INK}
                  strokeWidth={2}
                />
              );
            })}
            <Rect
              x={midX - labelW / 2}
              y={midY - 36}
              width={labelW}
              height={32}
              cornerRadius={4}
              fill={exceeds ? "#3b1714" : PARCHMENT}
              stroke={tone}
              strokeWidth={1.5}
              shadowColor="#000000"
              shadowBlur={8}
              shadowOpacity={0.7}
            />
            <Text
              x={midX - labelW / 2}
              y={midY - 32}
              width={labelW}
              align="center"
              text={labelMain}
              fontSize={11.5}
              fontFamily={fontFamily}
              fontStyle="bold"
              fill={exceeds ? "#ffd8cf" : "#1a1410"}
            />
            <Text
              x={midX - labelW / 2}
              y={midY - 17}
              width={labelW}
              align="center"
              text={
                dragWaypointsFeet.length > 0
                  ? `[W] curva (${dragWaypointsFeet.length}) · [Backspace] desfaz`
                  : "[W] ou botão direito: marcar curva"
              }
              fontSize={9.5}
              fontFamily={fontFamily}
              fill={exceeds ? "#f3b0a2" : "#5a4938"}
            />
          </Group>
        );
      })()}
    </Group>
  );
}
