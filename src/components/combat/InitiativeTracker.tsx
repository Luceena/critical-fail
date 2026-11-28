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
} from "lucide-react";
import {
  CONDITIONS_55E,
  CONDITION_KEYS,
  projectEncounterForViewer,
} from "@/engine";
import { cn } from "@/lib/utils";
import {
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
  const setSelectedTokenId = useSceneStore((state) => state.setSelectedTokenId);

  const encounter = useCombatStore((state) => state.encounter);
  const startEncounterFromActiveScene = useCombatStore(
    (state) => state.startEncounterFromActiveScene,
  );
  const endEncounter = useCombatStore((state) => state.endEncounter);
  const addTokenToEncounter = useCombatStore(
    (state) => state.addTokenToEncounter,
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

  return (
    <section
      aria-label="Rastreador de Iniciativa e Condições"
      className="rounded-xl border border-slate-800/90 bg-slate-950/90 px-3 py-2 shadow-lg backdrop-blur-md"
    >
      {/* Cabeçalho do Rastreador */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-200 hover:text-amber-300"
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
            <span className="text-[11px] text-slate-500">
              Sem combate ativo
            </span>
          )}

          {projected.hiddenTurnActive && (
            <span className="inline-flex items-center gap-1 rounded border border-purple-500/35 bg-purple-950/40 px-2 py-0.5 text-[11px] font-medium text-purple-200">
              <EyeOff className="h-3 w-3" aria-hidden="true" />
              Movimentação oculta nas sombras...
            </span>
          )}
        </div>

        {/* Controles do Mestre / Encontro */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {isGm && !projected.active && (
            <button
              type="button"
              onClick={startEncounterFromActiveScene}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-400"
            >
              <Play className="h-3 w-3 fill-current" />
              Iniciar Combate
            </button>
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
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-400"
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

              {selectedTokenId && (
                <button
                  type="button"
                  onClick={() => addTokenToEncounter(selectedTokenId)}
                  title="Adicionar token selecionado à Iniciativa"
                  className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  <Plus className="h-3 w-3" />
                  Token
                </button>
              )}

              <button
                type="button"
                onClick={endEncounter}
                title="Encerrar combate"
                className="inline-flex cursor-pointer items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                Encerrar
              </button>
            </>
          )}
        </div>
      </div>

      {!collapsed && (
        <div className="mt-2.5 space-y-2">
          {/* Lista Horizontal/Compacta de Combatentes na Ordem */}
          {projected.active && projected.visibleCombatants.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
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

                return (
                  <div
                    key={combatant.id}
                    onClick={() => {
                      if (combatant.tokenId) {
                        setSelectedTokenId(combatant.tokenId);
                      }
                    }}
                    className={cn(
                      "flex min-w-[205px] shrink-0 cursor-pointer flex-col justify-between rounded-lg border p-2 text-xs transition-all",
                      isTurn
                        ? "border-amber-400 bg-amber-500/15 shadow-[0_0_14px_rgba(251,191,36,0.2)]"
                        : "border-slate-800 bg-slate-900/80 hover:border-slate-700",
                      combatant.hiddenFromPlayers && "opacity-75 border-dashed",
                    )}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {combatant.tokenId && (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() =>
                              toggleCheckedToken(combatant.tokenId!)
                            }
                            title="Selecionar para Dano/Cura em lote"
                            className="h-3 w-3 accent-amber-400"
                          />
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

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isGm || combatant.disposition === "ally") {
                            rollCombatantInitiative(combatant.id);
                          }
                        }}
                        title="Clique para rerrolar Iniciativa (aplica Vantagem se Invisible)"
                        className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[11px] font-extrabold text-amber-300 hover:border-amber-400"
                      >
                        {combatant.initiativeTotal}
                      </button>
                    </div>

                    {/* PV + Condições */}
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-300">
                        <Heart className="h-3 w-3 text-emerald-400" />
                        {hpCurrent}/{hpMax}
                        {hpTemp > 0 && (
                          <span className="text-sky-300">+{hpTemp}</span>
                        )}
                      </span>

                      <div className="flex items-center gap-1">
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
                            className="cursor-pointer rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300 hover:border-amber-400"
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
                            className="cursor-pointer p-0.5 text-slate-500 hover:text-rose-300"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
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

          {/* Barra Rápida de Dano / Cura / PV Temp + Condição no Token Selecionado ou Marcados */}
          {targetTokenIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 text-xs">
              <span className="text-[11px] text-slate-300">
                Alvos selecionados: <strong>{targetTokenIds.length}</strong>
                {checkedTokenIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCheckedTokenIds([])}
                    className="ml-2 cursor-pointer text-amber-300 underline"
                  >
                    limpar
                  </button>
                )}
              </span>

              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  value={vitalAmount}
                  onChange={(e) => setVitalAmount(e.target.value)}
                  aria-label="Valor de dano, cura ou PV temporários"
                  className="w-14 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-center font-mono text-xs font-bold text-slate-100"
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
                  className="inline-flex cursor-pointer items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-bold text-rose-200 hover:bg-rose-500/25"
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
                  className="cursor-pointer rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-200 hover:bg-emerald-500/25"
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
                  className="cursor-pointer rounded border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 font-bold text-sky-200 hover:bg-sky-500/25"
                >
                  PV Temp
                </button>

                {targetTokenIds.length === 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCondTargetTokenId((prev) =>
                        prev === targetTokenIds[0] ? null : targetTokenIds[0]!,
                      )
                    }
                    className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-slate-300 hover:border-amber-400"
                  >
                    <ShieldAlert className="h-3 w-3 text-amber-400" />
                    Condições
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Seletor de Condição 5.5e com duração em rodadas e resumo PT-BR */}
          {condTargetTokenId && (
            <div className="space-y-2 rounded-lg border border-amber-500/35 bg-slate-900/95 p-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedCondition}
                  onChange={(e) =>
                    setSelectedCondition(e.target.value as ConditionKey)
                  }
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-semibold text-amber-200"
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
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-200"
                >
                  <option value="1">1 rodada</option>
                  <option value="2">2 rodadas</option>
                  <option value="3">3 rodadas</option>
                  <option value="5">5 rodadas</option>
                  <option value="10">10 rodadas (1 min)</option>
                  <option value="indef">Indefinida</option>
                </select>

                <button
                  type="button"
                  onClick={() => handleApplyCondition(condTargetTokenId)}
                  className="cursor-pointer rounded bg-amber-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-amber-400"
                >
                  Aplicar
                </button>

                <button
                  type="button"
                  onClick={() => setCondTargetTokenId(null)}
                  className="ml-auto cursor-pointer text-slate-400 hover:text-slate-200"
                >
                  Fechar
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                {CONDITIONS_55E[selectedCondition].summaryPtBr}
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
