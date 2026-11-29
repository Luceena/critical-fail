"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Lock, PanelRightClose, Send } from "lucide-react";
import {
  filterVisibleLogsForViewer,
  parseChatInput,
  performD20Test,
} from "@/engine";
import { cn } from "@/lib/utils";
import {
  useCharacterStore,
  useCombatStore,
  usePreferencesStore,
  useRoomStore,
  useSceneStore,
} from "@/store";
import type { ExhaustionLevel, RollMode, RollVisibility } from "@/types";
import { RollLogCard } from "./RollLogCard";

const QUICK_DICE = [4, 6, 8, 10, 12, 20, 100] as const;

const ROLL_MODES: ReadonlyArray<{ value: RollMode; label: string }> = [
  { value: "normal", label: "Normal" },
  { value: "advantage", label: "Vantagem" },
  { value: "disadvantage", label: "Desvantagem" },
];

const VISIBILITY_OPTIONS: ReadonlyArray<{
  value: RollVisibility;
  label: string;
  hint: string;
  icon: typeof Eye;
}> = [
  {
    value: "public",
    label: "Público",
    hint: "Visível para toda a mesa",
    icon: Eye,
  },
  {
    value: "gm_only",
    label: "Mestre",
    hint: "Visível para você e o Mestre (/gm)",
    icon: Lock,
  },
  {
    value: "blind",
    label: "Cego",
    hint: "Apenas o Mestre vê o resultado real (/blind)",
    icon: EyeOff,
  },
];

const EXHAUSTION_OPTIONS: readonly ExhaustionLevel[] = [0, 1, 2, 3, 4, 5];

export function ChatRollerPanel({
  className,
  onCollapse,
}: {
  className?: string;
  onCollapse?: () => void;
}) {
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);
  const self = useRoomStore((state) => state.self);
  const logs = useRoomStore((state) => state.logs);
  const sendChatMessage = useRoomStore((state) => state.sendChatMessage);
  const sendRoll = useRoomStore((state) => state.sendRoll);
  const rollDamageFromCard = useRoomStore((state) => state.rollDamageFromCard);
  const rerollDieWithInspiration = useRoomStore(
    (state) => state.rerollDieWithInspiration,
  );
  const rollConcentrationSave = useCharacterStore(
    (state) => state.rollConcentrationSave,
  );
  const characters = useCharacterStore((state) => state.characters);
  const scenes = useSceneStore((state) => state.scenes);
  const activeSceneId = useSceneStore((state) => state.activeSceneId);
  const selectedTokenId = useSceneStore((state) => state.selectedTokenId);
  const applyBatchVitalChange = useCombatStore(
    (state) => state.applyBatchVitalChange,
  );

  // Alvo para "Aplicar no alvo": token selecionado no mapa (somente Mestre)
  const activeScene =
    scenes.find((sc) => sc.id === activeSceneId) ?? scenes[0] ?? null;
  const targetToken =
    self?.role === "gm" && selectedTokenId
      ? (activeScene?.tokensState.tokens.find((t) => t.id === selectedTokenId) ??
        null)
      : null;
  const targetName = targetToken
    ? (characters.find((c) => c.id === targetToken.characterId)?.sheet.name ??
      targetToken.name)
    : null;
  const handleApplyDamage = (amount: number) => {
    if (targetToken && amount > 0) {
      applyBatchVitalChange([targetToken.id], "damage", amount);
    }
  };

  const [input, setInput] = useState("");
  const [rollMode, setRollMode] = useState<RollMode>("normal");
  const [visibility, setVisibility] = useState<RollVisibility>("public");
  const [exhaustion, setExhaustion] = useState<ExhaustionLevel>(0);
  const [commandError, setCommandError] = useState<string | null>(null);

  const feedEndRef = useRef<HTMLDivElement | null>(null);

  const visibleEntries = self
    ? filterVisibleLogsForViewer(logs, {
        memberId: self.memberId,
        role: self.role,
      })
    : [];

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [visibleEntries.length]);

  const handleQuickDie = (sides: (typeof QUICK_DICE)[number]) => {
    setCommandError(null);

    if (sides === 20) {
      const test = performD20Test({
        kind: "ability_check",
        abilityModifier: 0,
        exhaustion,
        advantageCount: rollMode === "advantage" ? 1 : 0,
        disadvantageCount: rollMode === "disadvantage" ? 1 : 0,
      });

      sendRoll({
        expression: test.roll.expression,
        visibility,
        flavor: "D20 Test Rápido",
        precomputedRoll: test.roll,
        d20Test: {
          kind: test.kind,
          rollMode: test.rollMode,
          exhaustion: test.exhaustion,
          exhaustionPenalty: test.exhaustionPenalty,
        },
      });
      return;
    }

    sendRoll({
      expression: `1d${sides}`,
      visibility,
      flavor: `Rolagem Rápida (d${sides})`,
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseChatInput(input, visibility);

    if (parsed.type === "empty") {
      return;
    }
    if (parsed.type === "error") {
      setCommandError(parsed.message);
      return;
    }

    setCommandError(null);
    if (parsed.type === "chat") {
      sendChatMessage(parsed.text, parsed.visibility);
    } else {
      sendRoll({
        expression: parsed.expression,
        visibility: parsed.visibility,
        flavor: parsed.flavor,
      });
    }
    setInput("");
  };

  return (
    <aside
      aria-label="Painel de Chat e Rolagens"
      className={cn(
        "frame flex h-full flex-col overflow-hidden",
        className,
      )}
    >
      {/* Cabeçalho do Painel */}
      <div className="flex items-center justify-between border-b border-slate-800 py-2 pr-2 pl-4">
        <h2 className="text-sm font-bold text-slate-100">Registro da mesa</h2>
        <div className="flex items-center gap-1">
          <span className="text-[11px] text-slate-500">
            {visibleEntries.length}{" "}
            {visibleEntries.length === 1 ? "entrada" : "entradas"}
          </span>
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              aria-label="Recolher registro"
              title="Recolher registro"
              className="tool-btn h-8 w-8"
            >
              <PanelRightClose className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Feed de Mensagens e Cards Ricos */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
        {visibleEntries.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-1 p-4 text-center">
            <p className="font-serif text-[15px] text-slate-400 italic">
              A mesa está em silêncio.
            </p>
            <p className="text-xs text-slate-500">
              Role um dado abaixo ou digite{" "}
              <code className="font-bold text-amber-400">/r 1d20+5</code>
            </p>
          </div>
        ) : (
          visibleEntries.map((item) => (
            <RollLogCard
              key={item.viewType === "full" ? item.entry.id : item.entryId}
              item={item}
              distanceUnit={distanceUnit}
              onRerollDie={rerollDieWithInspiration}
              onRollDamage={rollDamageFromCard}
              onRollConcentrationSave={rollConcentrationSave}
              applyTargetName={targetName}
              onApplyDamage={
                self?.role === "gm" ? handleApplyDamage : undefined
              }
            />
          ))
        )}
        <div ref={feedEndRef} />
      </div>

      {/* Controles Táticos de Rolagem */}
      <div className="space-y-2 border-t border-slate-800 p-3">
        {/* Linha 1: Visibilidade + Exaustão */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Visibilidade da rolagem"
            className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5"
          >
            {VISIBILITY_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = visibility === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setVisibility(opt.value)}
                  title={opt.hint}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors",
                    active
                      ? opt.value === "blind"
                        ? "bg-purple-500/25 text-purple-200 ring-1 ring-purple-400/40"
                        : opt.value === "gm_only"
                          ? "bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40"
                          : "bg-slate-800 text-slate-100"
                      : "text-slate-400 hover:text-slate-200",
                  )}
                >
                  <Icon className="h-3 w-3" aria-hidden="true" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
            <span>Exaustão:</span>
            <select
              value={exhaustion}
              onChange={(e) =>
                setExhaustion(Number(e.target.value) as ExhaustionLevel)
              }
              className="rounded-md border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-[11px] text-slate-200 focus:border-amber-400 focus:outline-none"
            >
              {EXHAUSTION_OPTIONS.map((lvl) => (
                <option key={lvl} value={lvl}>
                  Nível {lvl} {lvl > 0 ? `(${lvl * -2})` : ""}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Linha 2: Modo d20 (Normal | Vantagem | Desvantagem) */}
        <div
          role="group"
          aria-label="Modo de D20 Test"
          className="grid grid-cols-3 gap-1 rounded-lg border border-slate-800 bg-slate-950 p-0.5"
        >
          {ROLL_MODES.map((mode) => {
            const active = rollMode === mode.value;
            return (
              <button
                key={mode.value}
                type="button"
                onClick={() => setRollMode(mode.value)}
                className={cn(
                  "cursor-pointer rounded-md py-1 text-[11px] font-semibold transition-colors",
                  active
                    ? mode.value === "advantage"
                      ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                      : mode.value === "disadvantage"
                        ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
                        : "bg-slate-800 text-slate-100"
                    : "text-slate-400 hover:text-slate-200",
                )}
              >
                {mode.label}
              </button>
            );
          })}
        </div>

        {/* Linha 3: Barra Rápida de Dados */}
        <div className="grid grid-cols-7 gap-1">
          {QUICK_DICE.map((sides) => (
            <button
              key={sides}
              type="button"
              onClick={() => handleQuickDie(sides)}
              className={cn(
                "h-8 cursor-pointer rounded-sm border text-xs font-bold transition-all active:scale-95",
                sides === 20
                  ? "border-amber-500 bg-slate-900 text-amber-200 hover:bg-amber-950"
                  : "border-slate-700 bg-slate-900 text-slate-300 hover:border-amber-500 hover:text-amber-100",
              )}
            >
              d{sides}
            </button>
          ))}
        </div>

        {/* Erro de comando se houver */}
        {commandError && (
          <p
            role="alert"
            className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-2.5 py-1.5 text-[11px] text-rose-200"
          >
            {commandError}
          </p>
        )}

        {/* Linha 4: Input de Chat e Comandos (/r, /gm, /blind) */}
        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (commandError) {
                setCommandError(null);
              }
            }}
            placeholder="Fale, ou role: /r 1d20+5 · /gm · /blind"
            aria-label="Campo de mensagem ou comando de rolagem"
            className="h-10 min-w-0 flex-1 rounded-sm border border-slate-700 bg-slate-950 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Enviar mensagem ou rolagem"
            className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-sm border border-amber-400 bg-amber-500 text-[#1a1410] transition-colors hover:bg-amber-400"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </aside>
  );
}
