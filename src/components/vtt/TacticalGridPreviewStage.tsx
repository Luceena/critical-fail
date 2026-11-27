"use client";

import { useState } from "react";
import { Circle, Layer, Line, Rect, Stage, Text } from "react-konva";
import { FEET_PER_SQUARE, formatDistance } from "@/engine/units";
import type { DistanceUnit } from "@/types/vtt";

const COLS = 8;
const ROWS = 5;
const CELL_PX = 52;
const STAGE_WIDTH = COLS * CELL_PX;
const STAGE_HEIGHT = ROWS * CELL_PX;

const HERO_CELL = { col: 2, row: 2 };
const FOE_CELL = { col: 5, row: 2 };

export interface TacticalGridPreviewStageProps {
  distanceUnit: DistanceUnit;
}

export default function TacticalGridPreviewStage({
  distanceUnit,
}: TacticalGridPreviewStageProps) {
  const [targetCell, setTargetCell] = useState<{ col: number; row: number }>(
    FOE_CELL,
  );

  const deltaSquares = Math.max(
    Math.abs(targetCell.col - HERO_CELL.col),
    Math.abs(targetCell.row - HERO_CELL.row),
  );
  const measuredFeet = deltaSquares * FEET_PER_SQUARE;
  const measuredLabel = formatDistance(measuredFeet, distanceUnit);

  const heroCenterX = HERO_CELL.col * CELL_PX + CELL_PX / 2;
  const heroCenterY = HERO_CELL.row * CELL_PX + CELL_PX / 2;
  const targetCenterX = targetCell.col * CELL_PX + CELL_PX / 2;
  const targetCenterY = targetCell.row * CELL_PX + CELL_PX / 2;
  const midX = (heroCenterX + targetCenterX) / 2;
  const midY = (heroCenterY + targetCenterY) / 2;

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950 shadow-2xl">
        <Stage width={STAGE_WIDTH} height={STAGE_HEIGHT}>
          <Layer>
            {Array.from({ length: ROWS }).map((_, row) =>
              Array.from({ length: COLS }).map((__, col) => {
                const isTarget =
                  targetCell.col === col && targetCell.row === row;
                return (
                  <Rect
                    key={`${col}-${row}`}
                    x={col * CELL_PX}
                    y={row * CELL_PX}
                    width={CELL_PX}
                    height={CELL_PX}
                    fill={isTarget ? "rgba(245, 158, 11, 0.14)" : "#090d16"}
                    stroke="#1e293b"
                    strokeWidth={1}
                    onMouseEnter={() => setTargetCell({ col, row })}
                    onClick={() => setTargetCell({ col, row })}
                    onTap={() => setTargetCell({ col, row })}
                  />
                );
              }),
            )}

            {/* Linha de régua tática entre o Herói e a célula inspecionada */}
            <Line
              points={[heroCenterX, heroCenterY, targetCenterX, targetCenterY]}
              stroke="#fbbf24"
              strokeWidth={2}
              dash={[6, 4]}
              listening={false}
            />

            {/* Token do Guerreiro (Origem) */}
            <Circle
              x={heroCenterX}
              y={heroCenterY}
              radius={18}
              fill="#0f766e"
              stroke="#34d399"
              strokeWidth={2}
              listening={false}
            />
            <Text
              x={heroCenterX - 18}
              y={heroCenterY - 6}
              width={36}
              align="center"
              text="PJ"
              fontSize={12}
              fontStyle="bold"
              fill="#ecfdf5"
              listening={false}
            />

            {/* Token de Ameaça */}
            <Circle
              x={FOE_CELL.col * CELL_PX + CELL_PX / 2}
              y={FOE_CELL.row * CELL_PX + CELL_PX / 2}
              radius={18}
              fill="#7f1d1d"
              stroke="#f87171"
              strokeWidth={2}
              listening={false}
            />
            <Text
              x={FOE_CELL.col * CELL_PX + CELL_PX / 2 - 18}
              y={FOE_CELL.row * CELL_PX + CELL_PX / 2 - 6}
              width={36}
              align="center"
              text="NPC"
              fontSize={11}
              fontStyle="bold"
              fill="#fef2f2"
              listening={false}
            />

            {/* Etiqueta da régua */}
            {measuredFeet > 0 && (
              <Rect
                x={midX - 34}
                y={midY - 26}
                width={68}
                height={20}
                cornerRadius={4}
                fill="#0f172a"
                stroke="#f59e0b"
                strokeWidth={1}
                listening={false}
              />
            )}
            {measuredFeet > 0 && (
              <Text
                x={midX - 34}
                y={midY - 21}
                width={68}
                align="center"
                text={measuredLabel}
                fontSize={11}
                fontStyle="bold"
                fill="#fde68a"
                listening={false}
              />
            )}
          </Layer>
        </Stage>
      </div>

      <p className="text-center text-xs text-slate-400">
        Passe o cursor ou clique nas células da grade Konva 2D: régua medida em
        tempo real ({" "}
        <span className="font-mono font-semibold text-amber-300">
          {measuredLabel}
        </span>{" "}
        / {deltaSquares} {deltaSquares === 1 ? "quadrado" : "quadrados"}).
      </p>
    </div>
  );
}
