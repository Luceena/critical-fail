"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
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
      <div className="absolute inset-0 flex items-center justify-center bg-ink font-display text-sm tracking-[0.12em] text-slate-500">
        Acendendo as tochas…
      </div>
    ),
  },
);

const DEFAULT_CAMERA: CameraTransform = { x: 110, y: 96, scale: 0.9 };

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
    <>
      <DynamicTacticalMapStageInner
        camera={camera}
        onCameraChange={setCamera}
        polygonVerticesFeet={polygonVerticesFeet}
        onAddPolygonVertex={(pt) =>
          setPolygonVerticesFeet((prev) => [...prev, pt])
        }
        onFinishPolygon={handleFinishPolygon}
      />

      <TacticalMapToolbar
        camera={camera}
        onResetCamera={() => setCamera(DEFAULT_CAMERA)}
        polygonVertexCount={polygonVerticesFeet.length}
        onFinishPolygon={handleFinishPolygon}
        onCancelPolygon={handleCancelPolygon}
      />
    </>
  );
}
