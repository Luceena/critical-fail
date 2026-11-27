"use client";

import { useEffect } from "react";
import { Ruler } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePreferencesStore } from "@/store/usePreferencesStore";
import type { DistanceUnit } from "@/types/vtt";

const UNIT_OPTIONS: ReadonlyArray<{ value: DistanceUnit; label: string; hint: string }> = [
  { value: "ft", label: "Pés (ft)", hint: "5 ft / quad." },
  { value: "m", label: "Metros (m)", hint: "1,5 m / quad." },
];

export function UnitToggle({ className }: { className?: string }) {
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);
  const setDistanceUnit = usePreferencesStore((state) => state.setDistanceUnit);

  useEffect(() => {
    void usePreferencesStore.persist.rehydrate();
  }, []);

  return (
    <div
      role="group"
      aria-label="Seletor de unidade espacial"
      className={cn(
        "inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/90 p-1 shadow-inner",
        className,
      )}
    >
      <span className="hidden items-center gap-1.5 px-2 text-xs font-medium text-slate-400 sm:inline-flex">
        <Ruler className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
        Escala:
      </span>
      {UNIT_OPTIONS.map((option) => {
        const isActive = distanceUnit === option.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isActive}
            onClick={() => setDistanceUnit(option.value)}
            className={cn(
              "cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition-all",
              isActive
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50 shadow-sm"
                : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-200",
            )}
            title={`Exibir distâncias em ${option.label} (${option.hint})`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
