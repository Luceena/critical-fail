"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Dices,
  EyeOff,
  Flame,
  Heart,
  Play,
  Plus,
  ShieldAlert,
  Square,
  Swords,
  Trash2,
  X,
} from "lucide-react";
import {
  CONDITIONS_55E,
  CONDITION_KEYS,
  describeHealth,
  projectEncounterForViewer,
} from "@/engine";
import {
  dispositionFrameColor,
  initialsOf,
  temperColor,
} from "@/lib/ui/color";
import { cn } from "@/lib/utils";
import {
  isAllowed,
  useCharacterStore,
  useCombatStore,
  useRoomStore,
  useSceneStore,
} from "@/store";
import type { ConditionKey } from "@/types";

export function InitiativeTracker() {
  const self = useRoomStore((state) => state.self);
  const viewerRole = self?.role ?? "player";
  const isGm = viewerRole === "gm";

  const characters = useCharacterStore((state) => state.characters);
  const scenes = useSceneStore((state) => state.scenes);
  const activeSceneId = useSceneStore((state) => state.activeSceneId);
  const selectedTokenId = useSceneStore((state) => state.selectedTokenId);
  const focusOnToken = useSceneStore((state) => state.focusOnToken);

  const encounter = useCombatStore((state) => state.encounter);
  const isTurnOrderOpen = useCombatStore((state) => state.isTurnOrderOpen);
  const closeTurnOrder = useCombatStore((state) => state.closeTurnOrder);
  const startEncounterFromActiveScene = useCombatStore(
    (state) => state.startEncounterFromActiveScene,
  );
  const endEncounter = useCombatStore((state) => state.endEncounter);
  const addTokenToEncounter = useCombatStore(
    (state) => state.addTokenToEncounter,
  );
  const setCombatantInitiative = useCombatStore(
    (state) => state.setCombatantInitiative,
  );
  const removeCombatant = useCombatStore((state) => state.removeCombatant);
  const rollCombatantInitiative = useCombatStore(
    (state) => state.rollCombatantInitiative,
  );
  const rollAllMonstersInitiative = useCombatStore(
    (state) => state.rollAllMonstersInitiative,
  );
  const nextTurn = useCombatStore((state) => state.nextTurn);
  const previousTurn = useCombatStore((state) => state.previousTurn);
  const applyBatchVitalChange = useCombatStore(
    (state) => state.applyBatchVitalChange,
  );
  const upsertTokenCondition = useCombatStore(
    (state) => state.upsertTokenCondition,
  );
  const removeTokenCondition = useCombatStore(
    (state) => state.removeTokenCondition,
  );

  const [collapsed, setCollapsed] = useState(false);
  const [checkedTokenIds, setCheckedTokenIds] = useState<string[]>([]);
  const [vitalAmount, setVitalAmount] = useState("10");
  const [condTargetTokenId, setCondTargetTokenId] = useState<string | null>(
    null,
  );
  const [selectedCondition, setSelectedCondition] =
    useState<ConditionKey>("Prone");
  const [conditionRounds, setConditionRounds] = useState<string>("1");

  if (!isTurnOrderOpen) {
    return null;
  }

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

  const toggleCheckedToken = (tokenId: string) => {
    setCheckedTokenIds((prev) =>
      prev.includes(tokenId)
        ? prev.filter((id) => id !== tokenId)
        : [...prev, tokenId],
    );
  };

  // Alvos efetivos da barra rápida de PV: marcados na lista OU token selecionado no mapa
  const targetTokenIds =
    checkedTokenIds.length > 0
      ? checkedTokenIds
      : selectedTokenId
        ? [selectedTokenId]
        : [];

  const parsedVitalAmount = Math.max(1, Math.trunc(Number(vitalAmount) || 0));

  const handleApplyCondition = (tokenId: string) => {
    const rounds =
      conditionRounds === "indef"
        ? null
        : Math.max(1, Number(conditionRounds) || 1);
    upsertTokenCondition(tokenId, selectedCondition, rounds);
    setCondTargetTokenId(null);
  };

  const selectedTokenAlreadyInTurnOrder = Boolean(
    selectedTokenId &&
      encounter.combatants.some((c) => c.tokenId === selectedTokenId),
  );

  return (
    <aside
      aria-label="Gerenciar iniciativa"
      className="frame pointer-events-auto flex min-h-0 w-full flex-col overflow-hidden"
    >
      {/* Cabeçalho estilo Turn Order (Roll20) */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 px-3 py-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1.5 font-display text-sm font-bold text-slate-100 hover:text-amber-300"
          >
            <Swords className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            <span>Iniciativa</span>
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
            )}
          </button>

          {projected.active ? (
            <span className="rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-amber-300">
              Rodada {projected.round}
            </span>
          ) : (
            <span className="text-[11px] text-slate-500">Inativo</span>
          )}
        </div>

        <button
          type="button"
          onClick={closeTurnOrder}
          title="Fechar gerenciador de iniciativa"
          aria-label="Recolher Contador de Iniciativa"
          className="cursor-pointer rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {!collapsed && (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Controles do Mestre / Status de Turno */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800/80 px-2.5 py-2 text-xs">
            {isGm && !projected.active && (
              <button
                type="button"
                onClick={startEncounterFromActiveScene}
                className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-amber-400"
              >
                <Play className="h-3 w-3 fill-current" />
                Iniciar Combate na Cena
              </button>
            )}

            {!isGm && !projected.active && (
              <p className="text-[11px] text-slate-400">
                Role <strong className="text-amber-300">Iniciativa</strong> na sua
                barra ou na ficha para entrar na ordem.
              </p>
            )}

            {isGm && projected.active && (
              <>
                <button
                  type="button"
                  onClick={previousTurn}
                  title="Turno anterior"
                  className="cursor-pointer rounded border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:bg-slate-800"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={nextTurn}
                  className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-400"
                >
                  Próximo Turno
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>

                <button
                  type="button"
                  onClick={rollAllMonstersInitiative}
                  title="Rolar iniciativa em lote para monstros (respeita Vantagem de Invisible)"
                  className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
                >
                  <Dices className="h-3 w-3 text-amber-400" />
                  Monstros
                </button>

                {selectedTokenId && !selectedTokenAlreadyInTurnOrder && (
                  <button
                    type="button"
                    onClick={() => addTokenToEncounter(selectedTokenId)}
                    title="Adicionar token selecionado à Iniciativa"
                    className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                  >
                    <Plus className="h-3 w-3" />
                    Token
                  </button>
                )}

                <button
                  type="button"
                  onClick={endEncounter}
                  title="Encerrar combate"
                  aria-label="Encerrar combate"
                  className="inline-flex cursor-pointer items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
                >
                  <Square className="h-2.5 w-2.5 fill-current" />
                </button>
              </>
            )}

            {projected.hiddenTurnActive && (
              <span className="inline-flex w-full items-center gap-1 rounded border border-purple-500/35 bg-purple-950/40 px-2 py-1 text-[11px] font-medium text-purple-200">
                <EyeOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                Movimentação oculta nas sombras...
              </span>
            )}
          </div>

          {/* Lista Vertical Compacta de Combatentes (Do Maior para o Menor) */}
          {projected.active && projected.visibleCombatants.length > 0 && (
            <div className="flex-1 space-y-1.5 overflow-y-auto px-2.5 py-2">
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
                const hpMax = linkedChar
                  ? linkedChar.sheet.hpMax
                  : (tok?.hpMax ?? 1);
                const hpTemp = linkedChar
                  ? linkedChar.sheet.hpTemp
                  : (tok?.hpTemp ?? 0);
                const conditions = tok?.conditions ?? combatant.conditions;
                const isChecked = combatant.tokenId
                  ? checkedTokenIds.includes(combatant.tokenId)
                  : false;
                const canEditInit =
                  isGm ||
                  (combatant.characterId !== null &&
                    isAllowed({
                      kind: "set_character_initiative",
                      characterId: combatant.characterId,
                    }));
                const portraitColor =
                  tok?.color ??
                  (combatant.disposition === "hostile"
                    ? "#ef4444"
                    : combatant.disposition === "ally"
                      ? "#10b981"
                      : "#f59e0b");

                return (
                  <div
                    key={combatant.id}
                    onClick={() => {
                      if (combatant.tokenId) {
                        focusOnToken(combatant.tokenId);
                      }
                    }}
                    className={cn(
                      "cursor-pointer rounded-lg border px-2.5 py-1.5 text-xs transition-all",
                      isTurn
                        ? "border-amber-500 bg-amber-950 shadow-[0_0_14px_rgba(226,192,122,0.2)]"
                        : "border-slate-800 bg-slate-900/85 hover:border-slate-700",
                      combatant.hiddenFromPlayers && "border-dashed opacity-75",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      {/* Esquerda: Checkbox + Retrato/Iniciais + Nome + PV */}
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        {combatant.tokenId && (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() =>
                              toggleCheckedToken(combatant.tokenId!)
                            }
                            title="Selecionar para Dano/Cura em lote"
                            className="h-3 w-3 shrink-0 accent-amber-400"
                          />
                        )}

                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 font-display text-[10px] font-bold text-slate-50"
                          style={{
                            backgroundColor: temperColor(portraitColor),
                            borderColor: dispositionFrameColor(
                              combatant.disposition,
                            ),
                          }}
                        >
                          {initialsOf(combatant.name)}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            {isTurn && (
                              <span className="rounded bg-amber-400 px-1 py-0.2 font-mono text-[9px] font-extrabold text-slate-950">
                                VEZ
                              </span>
                            )}
                            <span className="truncate font-bold text-slate-100">
                              {combatant.name}
                            </span>
                            {combatant.hiddenFromPlayers && (
                              <EyeOff
                                className="h-3 w-3 shrink-0 text-purple-400"
                                aria-label="Oculto dos jogadores"
                              />
                            )}
                          </div>

                          <div className="mt-0.5 flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-300">
                              <Heart className="h-2.5 w-2.5 text-emerald-400" />
                              {isGm || combatant.disposition !== "hostile" ? (
                                <>
                                  {hpCurrent}/{hpMax}
                                  {hpTemp > 0 && (
                                    <span className="text-sky-300">+{hpTemp}</span>
                                  )}
                                </>
                              ) : (
                                describeHealth(hpCurrent, hpMax).labelPtBr
                              )}
                            </span>

                            {combatant.tokenId && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCondTargetTokenId((prev) =>
                                    prev === combatant.tokenId
                                      ? null
                                      : combatant.tokenId,
                                  );
                                }}
                                title="Adicionar Condição D&D 5.5e"
                                className="cursor-pointer rounded border border-slate-700 bg-slate-950 px-1 py-0.2 text-[9px] text-slate-300 hover:border-amber-400"
                              >
                                +Cond
                              </button>
                            )}

                            {isGm && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeCombatant(combatant.id);
                                }}
                                title="Remover da iniciativa"
                                className="cursor-pointer text-slate-500 hover:text-rose-300"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Direita: Número Grande de Iniciativa Editável + Rerrolar */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex shrink-0 items-center gap-1"
                      >
                        {canEditInit && (
                          <button
                            type="button"
                            onClick={() =>
                              rollCombatantInitiative(combatant.id)
                            }
                            title="Rerrolar Iniciativa no d20"
                            aria-label={`Rerrolar iniciativa de ${combatant.name}`}
                            className="cursor-pointer rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-amber-300"
                          >
                            <Dices className="h-3.5 w-3.5" />
                          </button>
                        )}

                        <input
                          type="number"
                          aria-label={`Iniciativa de ${combatant.name}`}
                          disabled={!canEditInit}
                          value={combatant.initiativeTotal}
                          onChange={(e) => {
                            const parsed = Number(e.target.value);
                            if (Number.isFinite(parsed)) {
                              setCombatantInitiative(combatant.id, parsed);
                            }
                          }}
                          title="Valor de Iniciativa (edite manualmente para reordenar)"
                          className="w-12 rounded-md border border-slate-700 bg-slate-950 px-1 py-1 text-center font-display text-base font-bold text-amber-300 focus:border-amber-400 focus:outline-none disabled:opacity-80"
                        />
                      </div>
                    </div>

                    {conditions.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {conditions.map((cond) => {
                          const meta = CONDITIONS_55E[cond.key];
                          return (
                            <span
                              key={cond.key}
                              title={`${meta.labelPtBr}: ${meta.summaryPtBr}`}
                              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-950"
                              style={{ backgroundColor: meta.color }}
                            >
                              {meta.shortBadge}
                              {cond.remainingRounds !== null &&
                                `(${cond.remainingRounds}r)`}
                              {combatant.tokenId && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeTokenCondition(
                                      combatant.tokenId!,
                                      cond.key,
                                    );
                                  }}
                                  className="ml-0.5 cursor-pointer font-extrabold hover:opacity-70"
                                >
                                  ×
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Barra Rápida Compacta de Dano / Cura / PV Temp + Condição */}
          {targetTokenIds.length > 0 && (
            <div className="space-y-1.5 border-t border-slate-800 bg-slate-900/90 p-2 text-xs">
              <div className="flex items-center justify-between text-[11px] text-slate-300">
                <span>
                  Alvos: <strong>{targetTokenIds.length}</strong>
                </span>
                {checkedTokenIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCheckedTokenIds([])}
                    className="cursor-pointer text-amber-300 underline"
                  >
                    limpar seleção
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                <input
                  type="number"
                  min={1}
                  value={vitalAmount}
                  onChange={(e) => setVitalAmount(e.target.value)}
                  aria-label="Valor de dano, cura ou PV temporários"
                  className="w-12 rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-center font-mono text-xs font-bold text-slate-100"
                />
                <button
                  type="button"
                  onClick={() =>
                    applyBatchVitalChange(
                      targetTokenIds,
                      "damage",
                      parsedVitalAmount,
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-bold text-rose-200 hover:bg-rose-500/25"
                >
                  <Flame className="h-3 w-3" />
                  Dano
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyBatchVitalChange(
                      targetTokenIds,
                      "heal",
                      parsedVitalAmount,
                    )
                  }
                  className="cursor-pointer rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25"
                >
                  Curar
                </button>
                <button
                  type="button"
                  onClick={() =>
                    applyBatchVitalChange(
                      targetTokenIds,
                      "temp",
                      parsedVitalAmount,
                    )
                  }
                  className="cursor-pointer rounded border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-bold text-sky-200 hover:bg-sky-500/25"
                >
                  +Temp
                </button>

                {targetTokenIds.length === 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCondTargetTokenId((prev) =>
                        prev === targetTokenIds[0] ? null : targetTokenIds[0]!,
                      )
                    }
                    title="Aplicar Condição"
                    className="ml-auto inline-flex cursor-pointer items-center gap-0.5 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[11px] text-slate-300 hover:border-amber-400"
                  >
                    <ShieldAlert className="h-3 w-3 text-amber-400" />
                    Cond
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Seletor de Condição 5.5e */}
          {condTargetTokenId && (
            <div className="space-y-1.5 border-t border-amber-500/35 bg-slate-950 p-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={selectedCondition}
                  onChange={(e) =>
                    setSelectedCondition(e.target.value as ConditionKey)
                  }
                  className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-semibold text-amber-200"
                >
                  {CONDITION_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {CONDITIONS_55E[key].labelPtBr}
                    </option>
                  ))}
                </select>

                <select
                  value={conditionRounds}
                  onChange={(e) => setConditionRounds(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-1.5 py-1 font-mono text-[11px] text-slate-200"
                >
                  <option value="1">1r</option>
                  <option value="2">2r</option>
                  <option value="3">3r</option>
                  <option value="5">5r</option>
                  <option value="10">10r</option>
                  <option value="indef">Indef.</option>
                </select>

                <button
                  type="button"
                  onClick={() => handleApplyCondition(condTargetTokenId)}
                  className="cursor-pointer rounded bg-amber-500 px-2 py-1 font-bold text-slate-950 hover:bg-amber-400"
                >
                  OK
                </button>

                <button
                  type="button"
                  onClick={() => setCondTargetTokenId(null)}
                  className="cursor-pointer p-0.5 text-slate-400 hover:text-slate-200"
                >
                  ✕
                </button>
              </div>
              <p className="text-[10px] leading-snug text-slate-400">
                {CONDITIONS_55E[selectedCondition].summaryPtBr}
              </p>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
