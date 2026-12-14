"use client";

import { ArrowRight, Eye, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCombatStore, useRoomStore, useSceneStore } from "@/store";

/**
 * Faixa exibida exclusivamente para o Mestre quando ele está pré-visualizando
 * uma cena diferente da cena publicada para os jogadores.
 * Posiciona-se abaixo da `InitiativeRibbon` no desktop para evitar colisão visual.
 */
export function ScenePreviewBanner() {
  const self = useRoomStore((state) => state.self);
  const isGm = self?.role === "gm";
  const encounterActive = useCombatStore((state) => state.encounter.active);

  const scenes = useSceneStore((state) => state.scenes);
  const activeSceneId = useSceneStore((state) => state.activeSceneId);
  const viewingSceneId = useSceneStore((state) => state.viewingSceneId);
  const activateScene = useSceneStore((state) => state.activateScene);
  const returnToActiveScene = useSceneStore(
    (state) => state.returnToActiveScene,
  );

  if (!isGm || !viewingSceneId || viewingSceneId === activeSceneId) {
    return null;
  }

  const viewed = scenes.find((s) => s.id === viewingSceneId);
  const published = scenes.find((s) => s.id === activeSceneId);
  if (!viewed) {
    return null;
  }

  return (
    <div
      role="status"
      className={cn(
        "frame pointer-events-auto absolute top-16 left-1/2 z-30 flex max-w-[calc(100vw-32px)] -translate-x-1/2 flex-wrap items-center gap-2 border-amber-400/60 px-3 py-1.5 text-xs text-amber-100",
        encounterActive ? "md:top-[108px]" : "md:top-[68px]",
      )}
    >
      <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
        Prévia: <strong className="text-amber-100">{viewed.name}</strong>
      </span>
      {published && (
        <span className="text-slate-400">
          · Mesa está em <span className="text-slate-200">{published.name}</span>
        </span>
      )}
      <div className="flex items-center gap-1.5 pl-1">
        <button
          type="button"
          onClick={() => activateScene(viewed.id)}
          className="inline-flex cursor-pointer items-center gap-1 rounded bg-amber-500 px-2.5 py-1 font-bold text-slate-950 transition hover:bg-amber-400"
        >
          Mover Mesa para cá
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={returnToActiveScene}
          className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-semibold text-slate-200 transition hover:border-amber-500/60 hover:bg-slate-800"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          Voltar
        </button>
      </div>
    </div>
  );
}
