"use client";

import { useId, useState } from "react";
import { cn } from "@/lib/utils";
import { useCharacterStore, useRoomStore } from "@/store";

const NO_OWNER = "";

/**
 * Seletor "Jogador: [membro | sem dono]" do Mestre (modo Supabase).
 * A troca passa pela RPC `set_character_owner`; não aparece para jogadores
 * nem no modo demo local.
 */
export function CharacterOwnerSelect({
  characterId,
  className,
}: {
  characterId: string;
  className?: string;
}) {
  const selectId = useId();
  const runtimeMode = useRoomStore((state) => state.runtimeMode);
  const self = useRoomStore((state) => state.self);
  const members = useRoomStore((state) => state.members);
  const ownerMemberId = useCharacterStore(
    (state) =>
      state.characters.find((c) => c.id === characterId)?.ownerMemberId ??
      null,
  );
  const setCharacterOwner = useCharacterStore(
    (state) => state.setCharacterOwner,
  );
  const [pending, setPending] = useState(false);

  if (runtimeMode !== "supabase" || self?.role !== "gm") {
    return null;
  }

  const handleChange = async (value: string) => {
    setPending(true);
    try {
      await setCharacterOwner(characterId, value === NO_OWNER ? null : value);
    } finally {
      setPending(false);
    }
  };

  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs", className)}>
      <label htmlFor={selectId} className="font-semibold text-slate-400">
        Jogador:
      </label>
      <select
        id={selectId}
        value={ownerMemberId ?? NO_OWNER}
        disabled={pending}
        onChange={(e) => void handleChange(e.target.value)}
        className="max-w-[150px] cursor-pointer truncate rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-xs text-slate-100 focus:border-amber-400 focus:outline-none disabled:opacity-60"
      >
        <option value={NO_OWNER}>sem dono</option>
        {members.map((member) => (
          <option key={member.id} value={member.id}>
            {member.displayName}
            {member.role === "gm" ? " (Mestre)" : ""}
          </option>
        ))}
      </select>
    </span>
  );
}
