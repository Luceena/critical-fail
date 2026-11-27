"use client";

import { useState } from "react";
import {
  Crown,
  EyeOff,
  Flame,
  Lock,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
} from "lucide-react";
import {
  WEAPON_MASTERIES,
  formatDistance,
  type BlindMaskedLogView,
  type FullLogView,
} from "@/engine";
import { cn } from "@/lib/utils";
import type { DistanceUnit, RollVisibility } from "@/types";

export interface RollLogCardProps {
  item: FullLogView | BlindMaskedLogView;
  distanceUnit: DistanceUnit;
  onRerollDie: (entryId: string, groupIndex: number, dieIndex: number) => void;
  onRollDamage: (
    damageFormula: string,
    critical: boolean,
    visibility: RollVisibility,
    sourceLabel?: string,
  ) => void;
  onRollConcentrationSave?: (
    characterId: string,
    dc: number,
    spellName?: string,
  ) => void;
}

const VISIBILITY_BADGE: Readonly<
  Record<RollVisibility, { label: string; className: string }>
> = {
  public: {
    label: "Público",
    className: "border-slate-700/80 bg-slate-800/70 text-slate-400",
  },
  gm_only: {
    label: "Apenas Mestre",
    className: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  },
  blind: {
    label: "Rolagem Cega",
    className: "border-purple-500/40 bg-purple-500/15 text-purple-300",
  },
};

function formatTimePtBr(isoString: string): string {
  try {
    const date = new Date(isoString);
    return date.toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function RollLogCard({
  item,
  distanceUnit,
  onRerollDie,
  onRollDamage,
  onRollConcentrationSave,
}: RollLogCardProps) {
  const [inspirationArmed, setInspirationArmed] = useState(false);

  if (item.viewType === "blind_masked") {
    return (
      <article className="rounded-xl border border-purple-500/30 bg-purple-950/20 p-3 shadow-sm">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-200">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: item.authorColor }}
            />
            <span>{item.authorName}</span>
          </div>
          <span className="inline-flex items-center gap-1 rounded border border-purple-500/40 bg-purple-500/15 px-1.5 py-0.5 text-[10px] font-medium text-purple-300">
            <EyeOff className="h-3 w-3" aria-hidden="true" />
            Cega
          </span>
        </div>

        {item.flavor && (
          <p className="mt-1.5 text-xs font-medium text-purple-200/90">
            {item.flavor}
          </p>
        )}

        <p className="mt-1.5 flex items-center gap-2 rounded-lg border border-purple-500/20 bg-slate-950/70 px-3 py-2 font-mono text-xs text-purple-300">
          <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {item.maskedText}
        </p>
      </article>
    );
  }

  const { entry } = item;
  const visBadge = VISIBILITY_BADGE[entry.visibility];

  // Card de mensagem de texto comum
  if (entry.kind === "chat" || !entry.payload.rollResult) {
    return (
      <article className="rounded-xl border border-slate-800/90 bg-slate-900/60 p-3">
        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-200">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: entry.authorColor }}
            />
            <span>{entry.authorName}</span>
            {entry.authorRole === "gm" ? (
              <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                <Crown className="h-2.5 w-2.5" aria-hidden="true" />
                Mestre
              </span>
            ) : (
              <span className="inline-flex items-center gap-0.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                <Shield className="h-2.5 w-2.5" aria-hidden="true" />
                Jogador
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {entry.visibility !== "public" && (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium",
                  visBadge.className,
                )}
              >
                <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                {visBadge.label}
              </span>
            )}
            <time className="font-mono text-[10px] text-slate-500">
              {formatTimePtBr(entry.createdAt)}
            </time>
          </div>
        </div>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">
          {entry.payload.text}
        </p>

        {entry.payload.concentrationPrompt && onRollConcentrationSave && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2">
            <span className="font-mono text-xs font-semibold text-amber-200">
              CD {entry.payload.concentrationPrompt.dc} · Constituição
            </span>
            <button
              type="button"
              onClick={() =>
                onRollConcentrationSave(
                  entry.payload.concentrationPrompt!.characterId,
                  entry.payload.concentrationPrompt!.dc,
                  entry.payload.concentrationPrompt!.spellName,
                )
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-md bg-amber-500 px-2.5 py-1 text-xs font-bold text-slate-950 transition-colors hover:bg-amber-400"
            >
              <Shield className="h-3.5 w-3.5" aria-hidden="true" />
              Rolar Save de CON
            </button>
          </div>
        )}
      </article>
    );
  }

  // Card Rico de Rolagem
  const roll = entry.payload.rollResult;
  const masteryKey = entry.payload.weaponMastery;
  const masteryInfo = masteryKey ? WEAPON_MASTERIES[masteryKey] : null;
  const labelEntries = Object.entries(roll.damageByLabel);
  const d20Meta = entry.payload.d20Test;

  return (
    <article
      className={cn(
        "rounded-xl border p-3.5 shadow-md transition-colors",
        roll.isCriticalSuccess
          ? "border-amber-400/60 bg-gradient-to-b from-amber-950/30 via-slate-900/90 to-slate-950"
          : roll.isCriticalFailure
            ? "border-rose-500/50 bg-gradient-to-b from-rose-950/30 via-slate-900/90 to-slate-950"
            : "border-slate-800 bg-slate-900/80",
      )}
    >
      {/* Cabeçalho: Autor + Visibilidade */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5 font-semibold text-slate-100">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: entry.authorColor }}
          />
          <span>{entry.authorName}</span>
          {entry.authorRole === "gm" && (
            <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
              <Crown className="h-2.5 w-2.5" aria-hidden="true" />
              Mestre
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {entry.visibility !== "public" && (
            <span
              className={cn(
                "rounded border px-1.5 py-0.5 text-[10px] font-medium",
                visBadge.className,
              )}
            >
              {visBadge.label}
            </span>
          )}
          <time className="font-mono text-[10px] text-slate-500">
            {formatTimePtBr(entry.createdAt)}
          </time>
        </div>
      </div>

      {/* Rótulo da Ação + Fórmula */}
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <div>
          {entry.payload.text && (
            <h4 className="text-xs font-bold tracking-wide text-slate-100">
              {entry.payload.text}
            </h4>
          )}
          <p className="font-mono text-[11px] text-slate-400">
            {roll.expression}
            {d20Meta && d20Meta.rollMode !== "normal" && (
              <span className="ml-1.5 text-amber-300">
                ({d20Meta.rollMode === "advantage" ? "Vantagem" : "Desvantagem"})
              </span>
            )}
            {d20Meta && d20Meta.exhaustion > 0 && (
              <span className="ml-1.5 text-rose-400">
                (Exaustão {d20Meta.exhaustion}: {d20Meta.exhaustionPenalty})
              </span>
            )}
          </p>
        </div>

        {/* Total em destaque */}
        <div
          className={cn(
            "flex min-w-[48px] flex-col items-center justify-center rounded-lg border px-2.5 py-1 font-mono",
            roll.isCriticalSuccess
              ? "border-amber-400/70 bg-amber-500/20 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.25)]"
              : roll.isCriticalFailure
                ? "border-rose-500/70 bg-rose-500/20 text-rose-200"
                : "border-slate-700 bg-slate-950 text-slate-50",
          )}
        >
          <span className="text-lg font-extrabold leading-none">
            {roll.total}
          </span>
        </div>
      </div>

      {/* Banners de 20 Natural / 1 Natural / Dano Crítico */}
      {(roll.isCriticalSuccess ||
        roll.isCriticalFailure ||
        entry.payload.isCriticalDamageRoll) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {roll.isCriticalSuccess && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-200">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              20 Natural · Sucesso Crítico!
            </span>
          )}
          {roll.isCriticalFailure && (
            <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/50 bg-rose-500/20 px-2 py-0.5 text-[11px] font-bold text-rose-200">
              1 Natural · Falha Crítica
            </span>
          )}
          {entry.payload.isCriticalDamageRoll && (
            <span className="inline-flex items-center gap-1 rounded-md border border-orange-400/40 bg-orange-500/15 px-2 py-0.5 text-[11px] font-semibold text-orange-200">
              <Flame className="h-3 w-3" aria-hidden="true" />
              Dados Dobrados (Crítico)
            </span>
          )}
        </div>
      )}

      {/* Dados individuais por grupo */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {roll.groups.map((group, gIdx) => (
          <div
            key={`${gIdx}-${group.sides}-${group.label ?? "raw"}`}
            className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-800/90 bg-slate-950/80 px-2 py-1"
          >
            <span className="mr-0.5 font-mono text-[10px] text-slate-500">
              {group.sign === -1 ? "-" : ""}d{group.sides}
              {group.label ? `[${group.label}]` : ""}:
            </span>
            {group.rolls.map((die, dIdx) => {
              const isNat20 =
                !die.discarded && group.sides === 20 && die.value === 20;
              const isNat1 =
                !die.discarded && group.sides === 20 && die.value === 1;

              return (
                <button
                  key={`${gIdx}-${dIdx}`}
                  type="button"
                  disabled={!inspirationArmed}
                  onClick={() => {
                    onRerollDie(entry.id, gIdx, dIdx);
                    setInspirationArmed(false);
                  }}
                  title={
                    inspirationArmed
                      ? `Rerrolar este d${group.sides} (${die.value}) com Heroic Inspiration`
                      : die.discarded
                        ? `d${group.sides}: ${die.value} (descartado)`
                        : `d${group.sides}: ${die.value}`
                  }
                  className={cn(
                    "inline-flex min-w-[24px] items-center justify-center rounded border px-1.5 py-0.5 font-mono text-xs font-bold transition-all",
                    die.discarded &&
                      "border-slate-800 bg-slate-900/50 text-slate-500 line-through opacity-45",
                    !die.discarded &&
                      isNat20 &&
                      "border-amber-400 bg-amber-500/25 text-amber-200",
                    !die.discarded &&
                      isNat1 &&
                      "border-rose-500 bg-rose-500/25 text-rose-200",
                    !die.discarded &&
                      !isNat20 &&
                      !isNat1 &&
                      die.isMax &&
                      "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
                    !die.discarded &&
                      !isNat20 &&
                      !isNat1 &&
                      !die.isMax &&
                      "border-slate-700 bg-slate-900 text-slate-200",
                    inspirationArmed &&
                      "cursor-pointer ring-2 ring-amber-400 hover:scale-105 hover:bg-amber-500/30 opacity-100",
                  )}
                >
                  {die.value}
                  {die.rerolledCount > 0 && (
                    <span
                      className="ml-0.5 text-[9px] text-amber-300"
                      aria-label="Rerrolado"
                    >
                      ↻
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}

        {roll.modifier !== 0 && (
          <span className="rounded border border-slate-800 bg-slate-950/70 px-2 py-1 font-mono text-xs text-slate-300">
            {roll.modifier > 0 ? `+${roll.modifier}` : roll.modifier}
          </span>
        )}
      </div>

      {/* Subtotais por rótulo de dano (`[slashing]`, `[fire]`, etc.) */}
      {labelEntries.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {labelEntries.map(([label, subtotal]) => (
            <span
              key={label}
              className="rounded border border-slate-700/80 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-emerald-300"
            >
              {label}: <strong>{subtotal}</strong>
            </span>
          ))}
        </div>
      )}

      {/* Badge e resumo de Weapon Mastery (Inglês técnico + resumo PT-BR) */}
      {masteryInfo && (
        <div className="mt-2.5 rounded-lg border border-emerald-500/25 bg-emerald-950/20 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] font-bold text-emerald-300">
              Weapon Mastery: {masteryInfo.name}
            </span>
            {masteryInfo.pushDistanceFeet !== undefined && (
              <span className="font-mono text-[10px] font-semibold text-amber-300">
                {formatDistance(masteryInfo.pushDistanceFeet, distanceUnit)}
              </span>
            )}
            {masteryInfo.speedReductionFeet !== undefined && (
              <span className="font-mono text-[10px] font-semibold text-amber-300">
                -{formatDistance(masteryInfo.speedReductionFeet, distanceUnit)}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-300">
            {masteryInfo.summaryPtBr}
          </p>
        </div>
      )}

      {/* Aviso de Heroic Inspiration utilizada */}
      {entry.payload.heroicInspirationUsedBy && (
        <p className="mt-2 flex items-center gap-1 text-[11px] text-amber-300/90">
          <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>
            <strong>Heroic Inspiration</strong> acionada por{" "}
            {entry.payload.heroicInspirationUsedBy}
          </span>
        </p>
      )}

      {/* Barra de ações contextuais do Card: Dano / Dano Crítico / Heroic Inspiration */}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 pt-2">
        {entry.payload.damageFormula && (
          <>
            <button
              type="button"
              onClick={() =>
                onRollDamage(
                  entry.payload.damageFormula!,
                  false,
                  entry.visibility,
                  entry.payload.text,
                )
              }
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition-colors hover:border-slate-600 hover:bg-slate-700"
            >
              <Swords className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              Rolar Dano
            </button>

            <button
              type="button"
              onClick={() =>
                onRollDamage(
                  entry.payload.damageFormula!,
                  true,
                  entry.visibility,
                  entry.payload.text,
                )
              }
              className={cn(
                "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                roll.isCriticalSuccess
                  ? "border-amber-400/70 bg-amber-500/25 text-amber-200 hover:bg-amber-500/35"
                  : "border-slate-700/80 bg-slate-900 text-slate-400 hover:border-amber-500/40 hover:text-amber-300",
              )}
            >
              <Flame className="h-3 w-3" aria-hidden="true" />
              Dano Crítico
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setInspirationArmed((prev) => !prev)}
          className={cn(
            "ml-auto inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors",
            inspirationArmed
              ? "border-amber-400 bg-amber-500/25 text-amber-200"
              : "border-slate-800 bg-slate-950/70 text-slate-400 hover:border-amber-500/40 hover:text-amber-300",
          )}
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          {inspirationArmed ? "Clique em um dado..." : "Heroic Inspiration"}
        </button>
      </div>
    </article>
  );
}
