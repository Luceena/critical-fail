"use client";

import { type ReactNode, useEffect, useState } from "react";
import {
  BookOpen,
  EyeOff,
  FlaskConical,
  Hourglass,
  MapPinPlus,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  WandSparkles,
  X,
} from "lucide-react";
import {
  CLASS_VISUAL_MAP,
  WEAPON_CATEGORY_ICON,
} from "@/components/sheet/semanticIcons";
import {
  SKILLS_PT_BR,
  WEAPON_MASTERIES,
  buildWeaponAttackStats,
  calculateSkillBonus,
  formatDistance,
  getEffectiveSpeedFeet,
} from "@/engine";
import { initialsOf } from "@/lib/ui/color";
import { cn } from "@/lib/utils";
import {
  useCharacterStore,
  useCombatStore,
  usePreferencesStore,
  useRoomStore,
  useSceneStore,
  useVisibleCharacters,
} from "@/store";
import type { ActionEconomyState } from "@/types";
import { NoCharacterState } from "@/components/sheet/NoCharacterState";

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/** Toggles de economia de ação com forma + cor (distinguíveis sem depender só da cor). */
const ECONOMY_SLOTS: ReadonlyArray<{
  key: keyof ActionEconomyState;
  label: string;
  tone: string;
  shape: (used: boolean) => ReactNode;
}> = [
  {
    key: "actionUsed",
    label: "Ação",
    tone: "text-emerald-300",
    shape: (used) => (
      <span
        className={cn(
          "h-3 w-3 rounded-full",
          used ? "border-2 border-slate-600" : "bg-vigor shadow-[0_0_8px_#7aa64e]",
        )}
      />
    ),
  },
  {
    key: "bonusActionUsed",
    label: "Ação Bônus",
    tone: "text-[#f0c48a]",
    shape: (used) => (
      <span
        className="h-0 w-0 border-r-[7px] border-b-[12px] border-l-[7px] border-r-transparent border-l-transparent"
        style={{ borderBottomColor: used ? "#4d4538" : "#d98b2b" }}
      />
    ),
  },
  {
    key: "reactionUsed",
    label: "Reação",
    tone: "text-purple-300",
    shape: (used) => (
      <span
        className={cn(
          "h-2.5 w-2.5 rotate-45",
          used ? "border-2 border-slate-600" : "bg-shadow",
        )}
      />
    ),
  },
  {
    key: "nickUsed",
    label: "Nick",
    tone: "text-sky-300",
    shape: (used) => (
      <span
        className={cn(
          "h-2.5 w-2.5 rounded-[2px]",
          used ? "border-2 border-slate-600" : "bg-arcane",
        )}
      />
    ),
  },
];

interface HotbarSlot {
  id: string;
  label: string;
  icon: ReactNode;
  badge?: string;
  tone?: string;
  onActivate: () => void;
  tooltip: {
    title: string;
    kind: string;
    kindTone: string;
    subtitle?: string;
    stats?: ReadonlyArray<{ label: string; value: string; tone?: string }>;
    body?: string;
  };
}

/**
 * Barra do personagem ativo no estilo BG3: retrato com CA e PV, economia de ação,
 * barra de habilidades com atalhos numéricos (1–9, 0) e botão de encerrar turno.
 */
export function PlayerActionBar() {
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);
  const self = useRoomStore((state) => state.self);
  const isGm = self?.role === "gm";

  // Jogador no Supabase: só as próprias fichas. Mestre e modo demo: todas.
  const {
    characters,
    activeCharacter,
    isRestricted: onlyOwnCharacters,
  } = useVisibleCharacters();
  const setActiveCharacter = useCharacterStore(
    (state) => state.setActiveCharacter,
  );
  const openSheet = useCharacterStore((state) => state.openSheet);
  const updateCharacterSheet = useCharacterStore(
    (state) => state.updateCharacterSheet,
  );
  const rollWeaponAttack = useCharacterStore((state) => state.rollWeaponAttack);
  const castPreparedSpell = useCharacterStore(
    (state) => state.castPreparedSpell,
  );
  const rollSkillCheck = useCharacterStore((state) => state.rollSkillCheck);
  const rollInitiative = useCharacterStore((state) => state.rollInitiative);
  const drinkHealingPotionBonusAction = useCharacterStore(
    (state) => state.drinkHealingPotionBonusAction,
  );
  const toggleActionSlot = useCharacterStore((state) => state.toggleActionSlot);
  const resetTurnEconomy = useCharacterStore((state) => state.resetTurnEconomy);

  const scenes = useSceneStore((state) => state.scenes);
  const activeSceneId = useSceneStore((state) => state.activeSceneId);
  const addTokenFromCharacter = useSceneStore(
    (state) => state.addTokenFromCharacter,
  );

  const encounter = useCombatStore((state) => state.encounter);
  const nextTurn = useCombatStore((state) => state.nextTurn);

  const [hoveredSlotId, setHoveredSlotId] = useState<string | null>(null);

  const activeChar = activeCharacter ?? undefined;

  const slots: HotbarSlot[] = [];
  if (activeChar) {
    const { sheet } = activeChar;
    const charId = activeChar.id;

    for (const weapon of sheet.weapons) {
      const WeaponIcon = WEAPON_CATEGORY_ICON[weapon.category];
      const stats = buildWeaponAttackStats(sheet, weapon);
      const mastery = weapon.weaponMastery
        ? WEAPON_MASTERIES[weapon.weaponMastery]
        : null;
      slots.push({
        id: `w-${weapon.id}`,
        label: weapon.name,
        icon: <WeaponIcon className="h-6 w-6" aria-hidden="true" />,
        badge: signed(stats.totalAttackBonus),
        onActivate: () => rollWeaponAttack(charId, weapon),
        tooltip: {
          title: weapon.name,
          kind: "Ação",
          kindTone: "border-emerald-700 bg-emerald-900 text-emerald-200",
          subtitle:
            weapon.rangeFeet && weapon.rangeFeet > 10
              ? `Ataque à distância · ${formatDistance(weapon.rangeFeet, distanceUnit)}`
              : `Ataque corpo a corpo · alcance ${formatDistance(weapon.rangeFeet ?? 5, distanceUnit)}`,
          stats: [
            { label: "Acerto", value: signed(stats.totalAttackBonus) },
            {
              label: "Dano",
              value: stats.resolvedDamageFormula
                .replace(/\[[^\]]*\]/g, "")
                .replace(/\s+/g, ""),
              tone: "text-rose-300",
            },
            ...(mastery
              ? [{ label: "Mastery", value: mastery.name, tone: "text-amber-300" }]
              : []),
          ],
          body: mastery?.summaryPtBr,
        },
      });
    }

    for (const spell of sheet.spellcasting.spells.slice(0, 4)) {
      slots.push({
        id: `s-${spell.id}`,
        label: spell.name,
        icon: <WandSparkles className="h-6 w-6" aria-hidden="true" />,
        badge: spell.level === 0 ? "T" : `${spell.level}º`,
        tone: "text-sky-300",
        onActivate: () => castPreparedSpell(charId, spell),
        tooltip: {
          title: spell.name,
          kind: spell.level === 0 ? "Truque" : `Magia ${spell.level}º círculo`,
          kindTone: "border-sky-700 bg-sky-900 text-sky-200",
          subtitle: [
            spell.concentration ? "Concentração" : null,
            spell.areaTemplate
              ? `${spell.areaTemplate.kind} ${formatDistance(spell.areaTemplate.sizeFeet, distanceUnit)}`
              : null,
            spell.rangeFeet
              ? `Alcance ${formatDistance(spell.rangeFeet, distanceUnit)}`
              : null,
          ]
            .filter(Boolean)
            .join(" · "),
          stats: spell.damageFormula
            ? [{ label: "Efeito", value: spell.damageFormula, tone: "text-rose-300" }]
            : undefined,
          body: spell.summaryPtBr,
        },
      });
    }

    slots.push({
      id: "potion",
      label: "Poção de Cura",
      icon: <FlaskConical className="h-6 w-6" aria-hidden="true" />,
      tone: "text-[#f0c48a]",
      onActivate: () => drinkHealingPotionBonusAction(charId),
      tooltip: {
        title: "Poção de Cura",
        kind: "Ação Bônus",
        kindTone: "border-[#8a5a1f] bg-[#3a2810] text-[#f0c48a]",
        stats: [{ label: "Cura", value: "2d4+2", tone: "text-emerald-300" }],
        body: "Regra 2024: beber uma poção usa a Ação Bônus.",
      },
    });

    slots.push({
      id: "initiative",
      label: "Iniciativa",
      icon: <Swords className="h-6 w-6" aria-hidden="true" />,
      tone: "text-amber-300",
      onActivate: () => rollInitiative(charId),
      tooltip: {
        title: "Rolar Iniciativa",
        kind: "Combate",
        kindTone: "border-amber-700 bg-amber-900 text-amber-200",
        body: "Rola e entra automaticamente na ordem de iniciativa.",
      },
    });

    for (const skillKey of sheet.favoriteSkills) {
      const meta = SKILLS_PT_BR[skillKey];
      const bonus = calculateSkillBonus({
        skill: skillKey,
        abilityScores: sheet.abilityScores,
        level: sheet.level,
        rank: sheet.skills[skillKey] ?? "none",
      });
      slots.push({
        id: `k-${skillKey}`,
        label: meta.name,
        icon: (
          <span className="font-display text-[13px] font-bold">
            {meta.name.slice(0, 3).toUpperCase()}
          </span>
        ),
        badge: signed(bonus),
        onActivate: () => rollSkillCheck(charId, skillKey, "public"),
        tooltip: {
          title: meta.name,
          kind: "Teste",
          kindTone: "border-slate-600 bg-slate-800 text-slate-200",
          stats: [{ label: "Bônus", value: signed(bonus) }],
        },
      });
    }

    if (sheet.favoriteSkills.includes("stealth")) {
      slots.push({
        id: "blind-stealth",
        label: "Furtividade cega",
        icon: <EyeOff className="h-6 w-6" aria-hidden="true" />,
        tone: "text-purple-300",
        onActivate: () => rollSkillCheck(charId, "stealth", "blind"),
        tooltip: {
          title: "Furtividade cega",
          kind: "Secreto",
          kindTone: "border-purple-700 bg-purple-900 text-purple-200",
          body: "Só o Mestre vê o resultado.",
        },
      });
    }
  }

  // Atalhos numéricos 1–9 e 0 para os slots da barra
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (!/^[0-9]$/.test(e.key)) {
        return;
      }
      const index = e.key === "0" ? 9 : Number(e.key) - 1;
      const slot = slots[index];
      if (slot) {
        e.preventDefault();
        slot.onActivate();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (!activeChar) {
    return onlyOwnCharacters ? <NoCharacterState /> : null;
  }

  const { sheet } = activeChar;
  const charId = activeChar.id;
  const classTheme = CLASS_VISUAL_MAP[sheet.classKey];
  const ClassIcon = classTheme.icon;
  const hpPercent = Math.min(
    100,
    Math.max(0, Math.round((sheet.hpCurrent / Math.max(1, sheet.hpMax)) * 100)),
  );
  const speedFeet = getEffectiveSpeedFeet(sheet.speedFeet, sheet.exhaustion);

  const activeScene =
    scenes.find((s) => s.id === activeSceneId) ?? scenes[0] ?? null;
  const hasTokenInActiveScene = Boolean(
    activeScene?.tokensState.tokens.some((tok) => tok.characterId === charId),
  );

  const activeCombatant = encounter.active
    ? encounter.combatants[encounter.activeTurnIndex]
    : undefined;
  const isMyTurn = Boolean(
    activeCombatant && activeCombatant.characterId === charId,
  );
  const canEndTurn = encounter.active && (isMyTurn || isGm);

  const hoveredSlot = slots.find((s) => s.id === hoveredSlotId) ?? null;

  return (
    <section
      aria-label={`Barra de ${sheet.name}`}
      className="pointer-events-auto relative flex max-w-full flex-wrap items-end justify-center gap-3 pt-2"
    >
      {/* Tooltip da habilidade sob o cursor */}
      {hoveredSlot && (
        <div
          role="tooltip"
          className="frame pointer-events-none absolute bottom-[calc(100%+8px)] left-1/2 z-40 w-72 -translate-x-1/2 p-3.5"
        >
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="font-display text-[15px] font-bold text-slate-100">
              {hoveredSlot.tooltip.title}
            </h3>
            <span
              className={cn(
                "shrink-0 rounded-sm border px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide uppercase",
                hoveredSlot.tooltip.kindTone,
              )}
            >
              {hoveredSlot.tooltip.kind}
            </span>
          </div>
          {hoveredSlot.tooltip.subtitle && (
            <p className="mt-0.5 text-xs text-slate-400">
              {hoveredSlot.tooltip.subtitle}
            </p>
          )}
          {hoveredSlot.tooltip.stats && (
            <dl className="mt-2.5 flex gap-5">
              {hoveredSlot.tooltip.stats.map((st) => (
                <div key={st.label}>
                  <dt className="label-caps">{st.label}</dt>
                  <dd
                    className={cn(
                      "text-lg font-extrabold text-slate-100",
                      st.tone,
                    )}
                  >
                    {st.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {hoveredSlot.tooltip.body && (
            <p className="mt-2 font-serif text-[13px] leading-snug text-slate-300 italic">
              {hoveredSlot.tooltip.body}
            </p>
          )}
        </div>
      )}

      {/* Retrato + PV + CA */}
      <div className="frame flex shrink-0 items-center gap-3 py-2.5 pr-3.5 pl-2.5">
        <button
          type="button"
          onClick={() => openSheet(charId)}
          title="Abrir ficha"
          aria-label={`Abrir ficha de ${sheet.name}`}
          className="relative shrink-0 cursor-pointer"
        >
          <span className="flex h-[72px] w-[72px] items-center justify-center rounded-full border-[3px] border-gold bg-[#5a2e20] font-display text-xl font-bold text-slate-50 shadow-[inset_0_0_18px_rgba(0,0,0,0.5)] transition-[filter] hover:brightness-110">
            {initialsOf(sheet.name)}
          </span>
          <span className="absolute -top-1 -left-1 flex h-6 w-6 items-center justify-center rounded-full border border-gold bg-ink text-amber-300">
            <ClassIcon className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span
            className="absolute -right-2 -bottom-1.5 flex h-9 w-8 items-center justify-center"
            title={`Classe de Armadura ${sheet.armorClass}`}
          >
            <Shield
              className="absolute inset-0 h-9 w-8 fill-[#241e17] text-gold"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <span className="relative font-display text-[13px] font-bold text-slate-100">
              {sheet.armorClass}
            </span>
          </span>
        </button>

        <div className="w-[164px] min-w-0">
          <label htmlFor="active-char" className="sr-only">
            Personagem controlado nesta aba
          </label>
          <select
            id="active-char"
            value={charId}
            onChange={(e) => setActiveCharacter(e.target.value)}
            className="w-full cursor-pointer truncate bg-transparent font-display text-[15px] font-bold text-slate-100 focus:outline-none"
          >
            {characters.map((c) => (
              <option key={c.id} value={c.id} className="bg-slate-900 font-sans">
                {c.sheet.name}
              </option>
            ))}
          </select>
          <p className="truncate text-xs text-slate-400">
            {sheet.className} {sheet.level}
            {sheet.subclass ? ` · ${sheet.subclass}` : ""}
          </p>

          <div
            className="relative mt-2 h-[18px] overflow-hidden rounded-sm border border-rose-800 bg-[#2b1712]"
            role="meter"
            aria-label="Pontos de vida"
            aria-valuemin={0}
            aria-valuemax={sheet.hpMax}
            aria-valuenow={sheet.hpCurrent}
          >
            <div
              className={cn(
                "h-full transition-[width] duration-300",
                hpPercent <= 25 ? "bg-rose-500" : "bg-rose-600",
              )}
              style={{ width: `${hpPercent}%` }}
            />
            {sheet.hpTemp > 0 && (
              <div className="absolute inset-y-0 right-0 w-1.5 bg-arcane" />
            )}
            <span className="absolute inset-0 flex items-center justify-center text-xs font-extrabold text-[#fff4ec] [text-shadow:0_1px_2px_#000]">
              {sheet.hpCurrent} / {sheet.hpMax}
              {sheet.hpTemp > 0 && (
                <span className="ml-1 text-sky-200">+{sheet.hpTemp}</span>
              )}
            </span>
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-300">
            <span>
              Desl.{" "}
              <b className="text-slate-100">
                {formatDistance(speedFeet, distanceUnit)}
              </b>
            </span>
            <button
              type="button"
              onClick={() =>
                updateCharacterSheet(charId, (prev) => ({
                  ...prev,
                  heroicInspiration: !prev.heroicInspiration,
                }))
              }
              aria-pressed={sheet.heroicInspiration}
              title="Heroic Inspiration"
              className={cn(
                "inline-flex cursor-pointer items-center gap-1",
                sheet.heroicInspiration
                  ? "text-amber-300"
                  : "text-slate-500 hover:text-slate-300",
              )}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Inspiration
            </button>
          </div>

          {(sheet.exhaustion > 0 || sheet.isConcentrating) && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {sheet.exhaustion > 0 && (
                <span className="rounded-sm border border-rose-800 bg-rose-950 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
                  Exaustão {sheet.exhaustion} ({sheet.exhaustion * -2})
                </span>
              )}
              {sheet.isConcentrating && (
                <span className="inline-flex max-w-full items-center gap-1 rounded-sm border border-amber-800 bg-amber-950 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                  <span className="truncate">
                    {sheet.concentratingSpellName ?? "Concentrando"}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateCharacterSheet(charId, (prev) => ({
                        ...prev,
                        isConcentrating: false,
                        concentratingSpellName: undefined,
                      }))
                    }
                    title="Encerrar Concentração (remove áreas acopladas no mapa)"
                    aria-label="Encerrar Concentração"
                    className="cursor-pointer hover:text-rose-200"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Economia de ação + barra de habilidades */}
      <div className="frame flex min-w-0 shrink-0 flex-col gap-2 px-3 py-2.5">
        <div className="flex items-center gap-3">
          <div
            role="group"
            aria-label="Economia de ação do turno"
            className="flex items-center gap-3"
          >
            {ECONOMY_SLOTS.map((slot) => {
              const used = sheet.actionEconomy[slot.key];
              return (
                <button
                  key={slot.key}
                  type="button"
                  onClick={() => toggleActionSlot(charId, slot.key)}
                  aria-pressed={used}
                  title={used ? `${slot.label}: gasta (clique para liberar)` : `${slot.label}: disponível`}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-bold tracking-wide uppercase transition-opacity",
                    used ? "text-slate-500 line-through" : slot.tone,
                  )}
                >
                  {slot.shape(used)}
                  {slot.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => resetTurnEconomy(charId)}
            title="Liberar Ação, Ação Bônus, Reação e Nick (novo turno)"
            aria-label="Liberar economia de ação"
            className="ml-auto inline-flex cursor-pointer items-center text-slate-500 hover:text-slate-200"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-[repeat(8,52px)] gap-1">
          {slots.map((slot, idx) => (
            <button
              key={slot.id}
              type="button"
              onClick={slot.onActivate}
              onMouseEnter={() => setHoveredSlotId(slot.id)}
              onMouseLeave={() =>
                setHoveredSlotId((prev) => (prev === slot.id ? null : prev))
              }
              onFocus={() => setHoveredSlotId(slot.id)}
              onBlur={() =>
                setHoveredSlotId((prev) => (prev === slot.id ? null : prev))
              }
              aria-label={`${slot.label}${idx < 10 ? ` (tecla ${idx === 9 ? 0 : idx + 1})` : ""}`}
              aria-keyshortcuts={idx < 10 ? String(idx === 9 ? 0 : idx + 1) : undefined}
              className={cn("hotbar-slot", slot.tone)}
            >
              {idx < 10 && (
                <span className="absolute top-0.5 left-1 text-[10px] font-bold text-slate-500">
                  {idx === 9 ? 0 : idx + 1}
                </span>
              )}
              {slot.icon}
              {slot.badge && (
                <span className="absolute right-0.5 bottom-0 text-[10px] font-extrabold text-slate-200 [text-shadow:0_1px_2px_#000]">
                  {slot.badge}
                </span>
              )}
            </button>
          ))}

          {activeScene && !hasTokenInActiveScene && (
            <button
              type="button"
              onClick={() => addTokenFromCharacter(activeChar)}
              onMouseEnter={() => setHoveredSlotId(null)}
              aria-label="Colocar token no mapa"
              title="Colocar token no mapa"
              className="hotbar-slot border-dashed border-emerald-700 text-emerald-300"
            >
              <MapPinPlus className="h-6 w-6" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Encerrar turno / Abrir ficha */}
      <div className="flex shrink-0 flex-col items-center gap-1.5 pb-1.5">
        {canEndTurn ? (
          <>
            <button
              type="button"
              onClick={nextTurn}
              aria-label="Encerrar turno"
              className="flex h-[78px] w-[78px] cursor-pointer items-center justify-center rounded-full border-2 border-gold-bright bg-[radial-gradient(circle_at_50%_35%,#4a3a22,#1f1812_70%)] text-amber-200 shadow-[0_0_0_4px_#1a1410,0_0_0_5px_#6b5638,0_8px_24px_rgba(0,0,0,0.6)] transition-transform hover:scale-[1.03] active:scale-95"
            >
              <Hourglass className="h-7 w-7" aria-hidden="true" />
            </button>
            <span className="text-[11px] font-bold tracking-[0.12em] text-amber-400 uppercase">
              {isMyTurn ? "Encerrar turno" : "Próximo turno"}
            </span>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => openSheet(charId)}
              aria-label="Abrir ficha"
              className="flex h-[64px] w-[64px] cursor-pointer items-center justify-center rounded-full border-2 border-bronze bg-slate-900 text-slate-300 shadow-[0_0_0_4px_#1a1410,0_8px_24px_rgba(0,0,0,0.6)] transition-colors hover:border-gold hover:text-amber-200"
            >
              <BookOpen className="h-6 w-6" aria-hidden="true" />
            </button>
            <span className="text-[11px] font-bold tracking-[0.12em] text-slate-400 uppercase">
              Ficha
            </span>
          </>
        )}
      </div>
    </section>
  );
}
