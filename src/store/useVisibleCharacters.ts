import { useMemo } from "react";
import { filterCharactersForViewer } from "@/engine";
import type { CampaignCharacter } from "@/types";
import { useCharacterStore } from "./useCharacterStore";
import { useRoomStore } from "./useRoomStore";

export interface VisibleCharacters {
  /** Fichas que este participante pode escolher/controlar na barra e nos seletores. */
  characters: CampaignCharacter[];
  /** Ficha ativa entre as visíveis (ou `null` se não houver nenhuma). */
  activeCharacter: CampaignCharacter | null;
  /** Jogador no Supabase: a lista é filtrada pelo dono da ficha. */
  isRestricted: boolean;
}

/**
 * Fichas visíveis para quem está nesta aba.
 * Jogador no Supabase: só as próprias. Mestre e modo demo local: todas.
 */
export function useVisibleCharacters(): VisibleCharacters {
  const allCharacters = useCharacterStore((state) => state.characters);
  const activeCharacterId = useCharacterStore(
    (state) => state.activeCharacterId,
  );
  const self = useRoomStore((state) => state.self);
  const runtimeMode = useRoomStore((state) => state.runtimeMode);

  return useMemo(() => {
    const viewer = self
      ? { role: self.role, selfMemberId: self.memberId, runtimeMode }
      : null;
    const characters = filterCharactersForViewer(allCharacters, viewer);
    return {
      characters,
      activeCharacter:
        characters.find((c) => c.id === activeCharacterId) ??
        characters[0] ??
        null,
      isRestricted: runtimeMode === "supabase" && self?.role !== "gm",
    };
  }, [allCharacters, activeCharacterId, self, runtimeMode]);
}
