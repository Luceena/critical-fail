"use client";

import { Plus, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCharacterStore } from "@/store";

/**
 * Jogador no Supabase sem nenhuma ficha própria: cria uma (a RLS permite o
 * insert com o próprio `owner_member_id`) ou pede uma ao Mestre.
 */
export function NoCharacterState({ className }: { className?: string }) {
  const createNewCharacter = useCharacterStore(
    (state) => state.createNewCharacter,
  );

  return (
    <div
      role="status"
      className={cn(
        "frame pointer-events-auto flex flex-col items-center gap-2 px-5 py-4 text-center",
        className,
      )}
    >
      <UserRound className="h-6 w-6 text-slate-500" aria-hidden="true" />
      <p className="font-display text-sm font-bold text-slate-100">
        Você ainda não tem personagem nesta mesa
      </p>
      <button
        type="button"
        onClick={() => createNewCharacter()}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-bronze px-3 py-1.5 text-sm font-bold text-amber-300 hover:border-gold hover:text-amber-200"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        Criar personagem
      </button>
      <p className="text-xs text-slate-400">
        ou peça ao Mestre para te entregar uma ficha
      </p>
    </div>
  );
}
