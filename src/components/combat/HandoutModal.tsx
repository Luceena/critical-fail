"use client";

import { useEffect, useState } from "react";
import { ScrollText, X } from "lucide-react";
import { resolveMediaAssetUrl } from "@/lib/media";
import { useCombatStore, useRoomStore } from "@/store";

export function HandoutModal() {
  const self = useRoomStore((state) => state.self);
  const activeHandout = useCombatStore((state) => state.activeSharedHandout);
  const dismissHandoutLocal = useCombatStore(
    (state) => state.dismissHandoutLocal,
  );
  const closeHandoutForEveryone = useCombatStore(
    (state) => state.closeHandoutForEveryone,
  );

  const [resolvedImgState, setResolvedImgState] = useState<{
    sourceRef: string;
    url: string;
  } | null>(null);

  const rawImageUrl = activeHandout?.imageUrl ?? null;

  useEffect(() => {
    if (!rawImageUrl) {
      return;
    }
    let cancelled = false;
    void resolveMediaAssetUrl(rawImageUrl).then((url) => {
      if (!cancelled && url) {
        setResolvedImgState({ sourceRef: rawImageUrl, url });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [rawImageUrl]);

  if (!activeHandout) {
    return null;
  }

  const displayImageUrl =
    rawImageUrl && resolvedImgState?.sourceRef === rawImageUrl
      ? resolvedImgState.url
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Handout: ${activeHandout.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-amber-500/40 bg-[#0b0f1b] text-slate-100 shadow-[0_0_50px_rgba(245,158,11,0.18)]">
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ScrollText className="h-5 w-5 text-amber-400" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold text-amber-200">
                {activeHandout.title}
              </h2>
              <p className="text-[11px] text-slate-400">
                Compartilhado por {activeHandout.sharedBy}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={dismissHandoutLocal}
            aria-label="Fechar Handout"
            className="cursor-pointer rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-5">
          {displayImageUrl && (
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={displayImageUrl}
                alt={activeHandout.title}
                className="max-h-[420px] w-full object-contain"
              />
            </div>
          )}

          {activeHandout.content && (
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-200">
              {activeHandout.content}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-800 bg-slate-950/90 px-5 py-3 text-xs">
          {self?.role === "gm" && (
            <button
              type="button"
              onClick={closeHandoutForEveryone}
              className="cursor-pointer rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 font-semibold text-rose-200 hover:bg-rose-500/25"
            >
              Fechar para Todos
            </button>
          )}
          <button
            type="button"
            onClick={dismissHandoutLocal}
            className="cursor-pointer rounded-lg bg-amber-500 px-3.5 py-1.5 font-bold text-slate-950 hover:bg-amber-400"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
