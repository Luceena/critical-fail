"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Dices, Eye, EyeOff, Lock, Send } from "lucide-react";
import {
  filterVisibleLogsForViewer,
  parseChatInput,
  performD20Test,
} from "@/engine";
import { cn } from "@/lib/utils";
import {
  useCharacterStore,
  usePreferencesStore,
  useRoomStore,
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

export function ChatRollerPanel({ className }: { className?: string }) {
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
        "flex h-full flex-col rounded-2xl border border-slate-800/90 bg-slate-950/90 shadow-2xl",
        className,
      )}
    >
      {/* Cabeçalho do Painel */}
      <div className="flex items-center justify-between border-b border-slate-800/90 px-4 py-3">
        <div className="flex items-center gap-2">
          <Dices className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
            Chat &amp; Rolagens da Mesa
          </h2>
        </div>
        <span className="font-mono text-[11px] text-slate-500">
          {visibleEntries.length}{" "}
          {visibleEntries.length === 1 ? "registro" : "registros"}
        </span>
      </div>

      {/* Feed de Mensagens e Cards Ricos */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {visibleEntries.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
            Nenhuma rolagem ou mensagem visível ainda. Use a barra de dados ou
            digite <code className="font-mono text-amber-300">/r 1d20 + 5</code>
            .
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
            />
          ))
        )}
        <div ref={feedEndRef} />
      </div>

      {/* Controles Táticos de Rolagem */}
      <div className="space-y-2.5 border-t border-slate-800/90 bg-slate-900/60 p-3">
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
                "cursor-pointer rounded-lg border py-1.5 font-mono text-xs font-bold transition-all active:scale-95",
                sides === 20
                  ? "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                  : "border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700 hover:bg-slate-800",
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
            placeholder="Mensagem ou /r 1d20+5, /gm 2d6, /blind 1d20+3..."
            aria-label="Campo de mensagem ou comando de rolagem"
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Enviar mensagem ou rolagem"
            className="inline-flex cursor-pointer items-center justify-center rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-400"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </form>
      </div>
    </aside>
  );
}
