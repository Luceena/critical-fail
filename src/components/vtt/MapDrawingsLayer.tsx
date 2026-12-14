"use client";

import { Arrow, Group, Layer, Line, Text } from "react-konva";
import { feetToCanvasPx, type GridCalibration } from "@/engine";
import { isAllowed, type MapTool } from "@/store";
import type { MapDrawingItem, TacticalPointFeet } from "@/types";

export interface DrawingStrokePreview {
  kind: "freehand";
  color: string;
  strokeWidthPx: number;
  pointsFeet: number[];
}

export interface DrawingArrowPreview {
  kind: "arrow";
  color: string;
  strokeWidthPx: number;
  fromFeet: TacticalPointFeet;
  toFeet: TacticalPointFeet;
}

export type ActiveDrawingPreview =
  | DrawingStrokePreview
  | DrawingArrowPreview
  | null;

interface MapDrawingsLayerProps {
  drawings: readonly MapDrawingItem[];
  grid: GridCalibration;
  activeTool: MapTool;
  preview: ActiveDrawingPreview;
  fontFamily: string;
  onEraseDrawing: (drawingId: string) => void;
}

function pointsFeetToPxFlat(
  pointsFeet: readonly number[],
  grid: GridCalibration,
): number[] {
  const out: number[] = [];
  for (let i = 0; i < pointsFeet.length; i += 2) {
    const xFeet = pointsFeet[i];
    const yFeet = pointsFeet[i + 1];
    if (xFeet === undefined || yFeet === undefined) continue;
    const px = feetToCanvasPx({ xFeet, yFeet }, grid);
    out.push(px.x, px.y);
  }
  return out;
}

/**
 * Camada 4 do Canvas: desenhos livres, setas táticas e rótulos de texto.
 * Fica abaixo da Fog of War para que anotações em salas ocultas permaneçam escondidas.
 */
export function MapDrawingsLayer({
  drawings,
  grid,
  activeTool,
  preview,
  fontFamily,
  onEraseDrawing,
}: MapDrawingsLayerProps) {
  const eraserActive = activeTool === "draw_eraser";

  return (
    <Layer listening={eraserActive}>
      {drawings.map((item) => {
        const canErase =
          eraserActive &&
          isAllowed({
            kind: "remove_drawing",
            authorMemberId: item.authorMemberId ?? null,
          });

        const handleErase = () => {
          if (canErase) {
            onEraseDrawing(item.id);
          }
        };

        if (item.kind === "freehand") {
          return (
            <Line
              key={item.id}
              points={pointsFeetToPxFlat(item.pointsFeet, grid)}
              stroke={item.color}
              strokeWidth={item.strokeWidthPx}
              lineCap="round"
              lineJoin="round"
              tension={0.3}
              hitStrokeWidth={canErase ? 18 : 0}
              listening={canErase}
              onClick={handleErase}
              onTap={handleErase}
            />
          );
        }

        if (item.kind === "arrow") {
          const fromPx = feetToCanvasPx(item.fromFeet, grid);
          const toPx = feetToCanvasPx(item.toFeet, grid);
          return (
            <Arrow
              key={item.id}
              points={[fromPx.x, fromPx.y, toPx.x, toPx.y]}
              stroke={item.color}
              fill={item.color}
              strokeWidth={item.strokeWidthPx}
              pointerLength={Math.max(10, item.strokeWidthPx * 3.5)}
              pointerWidth={Math.max(8, item.strokeWidthPx * 3)}
              lineCap="round"
              lineJoin="round"
              hitStrokeWidth={canErase ? 18 : 0}
              listening={canErase}
              onClick={handleErase}
              onTap={handleErase}
            />
          );
        }

        const posPx = feetToCanvasPx(item.positionFeet, grid);
        const fontSize = item.fontSizePx ?? 16;
        return (
          <Group
            key={item.id}
            x={posPx.x}
            y={posPx.y}
            listening={canErase}
            onClick={handleErase}
            onTap={handleErase}
          >
            <Text
              text={item.text}
              fontSize={fontSize}
              fontFamily={fontFamily}
              fontStyle="bold"
              fill={item.color}
              stroke="#0a0806"
              strokeWidth={3}
              fillAfterStrokeEnabled
              shadowColor="#000000"
              shadowBlur={6}
              shadowOpacity={0.85}
              padding={4}
            />
          </Group>
        );
      })}

      {/* Prévia do traço ou seta em andamento */}
      {preview?.kind === "freehand" && preview.pointsFeet.length >= 4 && (
        <Line
          points={pointsFeetToPxFlat(preview.pointsFeet, grid)}
          stroke={preview.color}
          strokeWidth={preview.strokeWidthPx}
          lineCap="round"
          lineJoin="round"
          tension={0.3}
          opacity={0.85}
          listening={false}
        />
      )}

      {preview?.kind === "arrow" && (
        <Arrow
          points={(() => {
            const f = feetToCanvasPx(preview.fromFeet, grid);
            const t = feetToCanvasPx(preview.toFeet, grid);
            return [f.x, f.y, t.x, t.y];
          })()}
          stroke={preview.color}
          fill={preview.color}
          strokeWidth={preview.strokeWidthPx}
          pointerLength={Math.max(10, preview.strokeWidthPx * 3.5)}
          pointerWidth={Math.max(8, preview.strokeWidthPx * 3)}
          opacity={0.85}
          listening={false}
        />
      )}
    </Layer>
  );
}
