import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { DistanceUnit } from "@/types/vtt";

export interface PreferencesState {
  distanceUnit: DistanceUnit;
  setDistanceUnit: (unit: DistanceUnit) => void;
  toggleDistanceUnit: () => void;
}

/**
 * Store global de preferências de interface do jogador/mestre.
 * Usa `skipHydration: true` para evitar divergência de SSR no App Router;
 * componentes cliente disparam `usePreferencesStore.persist.rehydrate()` no mount.
 */
export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      distanceUnit: "ft",
      setDistanceUnit: (distanceUnit) => set({ distanceUnit }),
      toggleDistanceUnit: () =>
        set((state) => ({
          distanceUnit: state.distanceUnit === "ft" ? "m" : "ft",
        })),
    }),
    {
      name: "tabletop-vtt-preferences",
      skipHydration: true,
    },
  ),
);
