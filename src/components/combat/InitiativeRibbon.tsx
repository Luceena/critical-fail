"use client";

import { ChevronLeft, ChevronRight, ListOrdered, Play } from "lucide-react";
import { describeHealth, projectEncounterForViewer } from "@/engine";
import { initialsOf, dispositionFrameColor, temperColor } from "@/lib/ui/color";
import { cn } from "@/lib/utils";
import {
  useCharacterStore,
  useCombatStore,
  useRoomStore,
  useSceneStore,
} from "@/store";

/**
 * Ordem de iniciativa em medalhões no topo da mesa (estilo BG3).
 * Clique em um medalhão para centralizar a câmera no token.
 * O gerenciamento detalhado continua no `InitiativeTracker`.
 */
export function InitiativeRibbon() {
  const self = useRoomStore((state) => state.self);
  const viewerRole = self?.role ?? "player";
  const isGm = viewerRole === "gm";

  const characters = useCharacterStore((state) => state.characters);
  const scenes = useSceneStore((state) => state.scenes);
  const activeSceneId = useSceneStore((state) => state.activeSceneId);
  const focusOnToken = useSceneStore((state) => state.focusOnToken);

  const encounter = useCombatStore((state) => state.encounter);
  const isTurnOrderOpen = useCombatStore((state) => state.isTurnOrderOpen);
  const toggleTurnOrder = useCombatStore((state) => state.toggleTurnOrder);
  const nextTurn = useCombatStore((state) => state.nextTurn);
  const previousTurn = useCombatStore((state) => state.previousTurn);
  const startEncounterFromActiveScene = useCombatStore(
    (state) => state.startEncounterFromActiveScene,
  );

  const activeScene =
    scenes.find((s) => s.id === activeSceneId) ?? scenes[0] ?? null;
  const sceneTokens = activeScene?.tokensState.tokens ?? [];
  const hiddenTokenIds = new Set(
    sceneTokens.filter((t) => Boolean(t.hiddenFromPlayers)).map((t) => t.id),
  );
  const projected = projectEncounterForViewer(
    encounter,
    viewerRole,
    hiddenTokenIds,
  );

  if (!projected.active) {
    if (!isGm) {
      return null;
    }
    return (
      <div className="absolute top-4 left-1/2 z-30 hidden -translate-x-1/2 md:block">
        <button
          type="button"
          onClick={startEncounterFromActiveScene}
          className="frame inline-flex h-11 cursor-pointer items-center gap-2 px-4 font-display text-sm font-bold tracking-[0.06em] text-amber-300 hover:text-amber-100"
        >
          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
          Iniciar combate
        </button>
      </div>
    );
  }

  return (
    <nav
      aria-label="Ordem de iniciativa"
      className="absolute top-3 left-1/2 z-30 hidden max-w-[calc(100vw-760px)] min-w-0 -translate-x-1/2 items-start gap-2 md:flex"
    >
      <div className="frame mt-1.5 flex h-[54px] w-[54px] shrink-0 flex-col items-center justify-center">
        <span className="text-[9px] font-bold tracking-[0.14em] text-slate-400 uppercase">
          Rodada
        </span>
        <span className="font-display text-xl leading-none font-bold text-amber-400">
          {projected.round}
        </span>
      </div>

      {isGm && (
        <button
          type="button"
          onClick={previousTurn}
          aria-label="Turno anterior"
          title="Turno anterior"
          className="tool-btn mt-[11px] h-11 w-8 shrink-0"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
      )}

      <ol className="flex min-w-0 items-start gap-2 overflow-x-auto px-1 pt-1 pb-2">
        {projected.visibleCombatants.map((combatant) => {
          const isTurn = projected.activeCombatantId === combatant.id;
          const tok = combatant.tokenId
            ? sceneTokens.find((t) => t.id === combatant.tokenId)
            : undefined;
          const linkedChar = combatant.characterId
            ? characters.find((c) => c.id === combatant.characterId)
            : undefined;
          const hpCurrent = linkedChar
            ? linkedChar.sheet.hpCurrent
            : (tok?.hpCurrent ?? 0);
          const hpMax = linkedChar ? linkedChar.sheet.hpMax : (tok?.hpMax ?? 1);
          const health = describeHealth(hpCurrent, hpMax);
          const showNumbers = isGm || combatant.disposition !== "hostile";
          const baseColor =
            tok?.color ??
            (combatant.disposition === "hostile"
              ? "#a3402c"
              : combatant.disposition === "ally"
                ? "#5f8a3c"
                : "#8a7d66");
          const isDown = health.key === "down";

          return (
            <li key={combatant.id} className="flex shrink-0 flex-col items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  if (combatant.tokenId) {
                    focusOnToken(combatant.tokenId);
                  }
                }}
                title={`${combatant.name} · Iniciativa ${combatant.initiativeTotal} · ${
                  showNumbers ? `${hpCurrent}/${hpMax} PV` : health.labelPtBr
                }`}
                aria-current={isTurn ? "true" : undefined}
                className={cn(
                  "relative flex cursor-pointer items-center justify-center rounded-full border-2 font-display font-bold text-slate-50 transition-transform hover:-translate-y-0.5",
                  isTurn
                    ? "animate-turn-glow h-16 w-16 border-ink text-lg"
                    : "mt-2 h-12 w-12 text-sm",
                  combatant.hiddenFromPlayers && "border-dashed opacity-60",
                  isDown && "grayscale",
                )}
                style={{
                  backgroundColor: temperColor(baseColor),
                  borderColor: isTurn
                    ? undefined
                    : dispositionFrameColor(combatant.disposition),
                  textShadow: "0 1px 2px #000",
                }}
              >
                {initialsOf(combatant.name)}
                {/* Barra de PV sob o medalhão (inimigos: só o Mestre) */}
                {showNumbers && (
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-1 left-1/2 h-1 w-3/4 -translate-x-1/2 overflow-hidden rounded-sm bg-[#2b1712] ring-1 ring-ink"
                  >
                    <span
                      className={cn(
                        "block h-full",
                        health.key === "unhurt" || health.key === "wounded"
                          ? "bg-vigor"
                          : "bg-rose-500",
                      )}
                      style={{
                        width: `${Math.round(
                          (Math.max(0, hpCurrent) / Math.max(1, hpMax)) * 100,
                        )}%`,
                      }}
                    />
                  </span>
                )}
              </button>
              <span
                className={cn(
                  "max-w-[72px] truncate text-[10px] font-bold",
                  isTurn
                    ? "tracking-[0.08em] text-amber-300 uppercase"
                    : "text-slate-300",
                )}
              >
                {isTurn
                  ? `${combatant.name.split(" ")[0]} · ${combatant.initiativeTotal}`
                  : combatant.initiativeTotal}
              </span>
            </li>
          );
        })}

        {projected.hiddenTurnActive && (
          <li className="mt-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-purple-500 bg-purple-950 font-display text-lg text-purple-300">
            ?
          </li>
        )}
      </ol>

      {isGm && (
        <button
          type="button"
          onClick={nextTurn}
          aria-label="Próximo turno"
          title="Próximo turno"
          className="tool-btn mt-[11px] h-11 w-8 shrink-0"
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      )}

      <button
        type="button"
        onClick={toggleTurnOrder}
        aria-pressed={isTurnOrderOpen}
        aria-label="Gerenciar iniciativa"
        title="Gerenciar iniciativa"
        className="frame mt-1.5 flex h-[54px] w-11 shrink-0 cursor-pointer items-center justify-center text-slate-300 hover:text-amber-200 aria-pressed:text-amber-300"
      >
        <ListOrdered className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>
    </nav>
  );
}
