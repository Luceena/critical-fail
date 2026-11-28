"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { InitiativeTracker } from "@/components/combat/InitiativeTracker";
import { useSceneStore } from "@/store";
import type { TacticalPointFeet } from "@/types";
import {
  TacticalMapToolbar,
  type CameraTransform,
} from "./TacticalMapToolbar";

const DynamicTacticalMapStageInner = dynamic(
  () => import("./TacticalMapStageInner"),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[420px] w-full flex-1 items-center justify-center rounded-xl border border-slate-800 bg-[#05070d] font-mono text-xs text-slate-400">
        Inicializando palco tático Konva 2D (client-only)...
      </div>
    ),
  },
);

const DEFAULT_CAMERA: CameraTransform = { x: 16, y: 16, scale: 0.9 };

export function TacticalMapStage() {
  const appendFogOperation = useSceneStore((state) => state.appendFogOperation);
  const setActiveTool = useSceneStore((state) => state.setActiveTool);

  const [camera, setCamera] = useState<CameraTransform>(DEFAULT_CAMERA);
  const [polygonVerticesFeet, setPolygonVerticesFeet] = useState<
    TacticalPointFeet[]
  >([]);

  const handleFinishPolygon = () => {
    if (polygonVerticesFeet.length >= 3) {
      appendFogOperation({
        id: crypto.randomUUID(),
        mode: "reveal",
        shape: "polygon",
        pointsFeet: polygonVerticesFeet.flatMap((p) => [p.xFeet, p.yFeet]),
      });
    }
    setPolygonVerticesFeet([]);
    setActiveTool("select");
  };

  const handleCancelPolygon = () => {
    setPolygonVerticesFeet([]);
    setActiveTool("select");
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-2">
      <TacticalMapToolbar
        camera={camera}
        onResetCamera={() => setCamera(DEFAULT_CAMERA)}
        polygonVertexCount={polygonVerticesFeet.length}
        onFinishPolygon={handleFinishPolygon}
        onCancelPolygon={handleCancelPolygon}
      />

      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* Contador de Iniciativa Flutuante estilo Turn Order do Roll20 */}
        <InitiativeTracker />

        <DynamicTacticalMapStageInner
          camera={camera}
          onCameraChange={setCamera}
          polygonVerticesFeet={polygonVerticesFeet}
          onAddPolygonVertex={(pt) =>
            setPolygonVerticesFeet((prev) => [...prev, pt])
          }
          onFinishPolygon={handleFinishPolygon}
        />
      </div>
    </div>
  );
}
