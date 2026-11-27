"use client";

import dynamic from "next/dynamic";
import type { DistanceUnit } from "@/types/vtt";

const DynamicTacticalGridPreviewStage = dynamic(
  () => import("./TacticalGridPreviewStage"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[260px] w-full max-w-[416px] items-center justify-center rounded-lg border border-slate-800 bg-slate-950/80 text-xs font-mono text-slate-400">
        Inicializando canvas tático 2D (Konva client-only)...
      </div>
    ),
  },
);

export function TacticalGridPreview({
  distanceUnit,
}: {
  distanceUnit: DistanceUnit;
}) {
  return <DynamicTacticalGridPreviewStage distanceUnit={distanceUnit} />;
}
