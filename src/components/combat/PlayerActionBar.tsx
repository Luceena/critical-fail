"use client";

import {
  EyeOff,
  FlaskConical,
  Heart,
  MapPinPlus,
  RotateCcw,
  Sparkles,
  Swords,
  WandSparkles,
  X,
  Zap,
} from "lucide-react";
import {
  CLASS_VISUAL_MAP,
  WEAPON_CATEGORY_ICON,
} from "@/components/sheet/semanticIcons";
import {
  SKILLS_PT_BR,
  buildWeaponAttackStats,
  calculateSkillBonus,
} from "@/engine";
import { cn } from "@/lib/utils";
import { useCharacterStore, useSceneStore } from "@/store";
import type { ActionEconomyState } from "@/types";

const ECONOMY_SLOTS: ReadonlyArray<{
  key: keyof ActionEconomyState;
  label: string;
  activeClass: string;
}> = [
  {
    key: "actionUsed",
    label: "Ação",
    activeClass: "border-amber-400/60 bg-amber-500/20 text-amber-200",
  },
  {
    key: "bonusActionUsed",
    label: "Ação Bônus",
    activeClass: "border-emerald-400/60 bg-emerald-500/20 text-emerald-200",
  },
  {
    key: "reactionUsed",
    label: "Reação",
    activeClass: "border-sky-400/60 bg-sky-500/20 text-sky-200",
  },
  {
    key: "nickUsed",
    label: "Nick",
    activeClass: "border-purple-400/60 bg-purple-500/20 text-purple-200",
  },
];

export function PlayerActionBar() {
  const characters = useCharacterStore((state) => state.characters);
  const activeCharacterId = useCharacterStore(
    (state) => state.activeCharacterId,
  );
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

  const activeChar =
    characters.find((c) => c.id === activeCharacterId) ?? characters[0];

  if (!activeChar) {
    return null;
  }

  const { sheet } = activeChar;
  const charId = activeChar.id;
  const classTheme = CLASS_VISUAL_MAP[sheet.classKey];
  const ClassIcon = classTheme.icon;
  const hpPercent = Math.min(
    100,
    Math.max(0, Math.round((sheet.hpCurrent / Math.max(1, sheet.hpMax)) * 100)),
  );

  const activeScene =
    scenes.find((s) => s.id === activeSceneId) ?? scenes[0] ?? null;
  const hasTokenInActiveScene = Boolean(
    activeScene?.tokensState.tokens.some((tok) => tok.characterId === charId),
  );

  return (
    <section
      aria-label="Action Bar do Personagem Ativo"
      className="shrink-0 space-y-2 rounded-xl border border-slate-800/90 bg-slate-950/90 p-2.5 shadow-xl backdrop-blur-sm"
    >
      {/* Linha Superior: Personagem + Abrir Ficha + Colocar Token + PV/Status + Economia de Ação */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* Seletor de Personagem + Botão Abrir Ficha */}
          <button
            type="button"
            onClick={() => openSheet(charId)}
            className={cn(
              "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-all hover:brightness-110",
              classTheme.badgeClass,
            )}
          >
            <ClassIcon className="h-4 w-4" aria-hidden="true" />
            Abrir Ficha
          </button>

          {/* Botão 1 clique caso o personagem ativo ainda não tenha token na cena */}
          {activeScene && !hasTokenInActiveScene && (
            <button
              type="button"
              onClick={() => addTokenFromCharacter(activeChar)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-3 py-1.5 text-xs font-extrabold text-emerald-200 shadow-sm transition-colors hover:bg-emerald-500/30"
            >
              <MapPinPlus className="h-3.5 w-3.5" aria-hidden="true" />
              + Colocar Token no Mapa
            </button>
          )}

          <select
            aria-label="Personagem controlado nesta aba"
            value={charId}
            onChange={(e) => setActiveCharacter(e.target.value)}
            className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-100 focus:border-amber-400 focus:outline-none"
          >
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.sheet.name} · {c.sheet.className} {c.sheet.level}
              </option>
            ))}
          </select>

          {/* Barra Rápida de PV + PV Temp */}
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1">
            <Heart
              className={cn(
                "h-3.5 w-3.5",
                sheet.hpCurrent === 0 ? "text-rose-500" : "text-emerald-400",
              )}
              aria-hidden="true"
            />
            <div className="w-20">
              <div className="flex justify-between font-mono text-[11px] font-bold">
                <span className="text-slate-100">
                  {sheet.hpCurrent}/{sheet.hpMax}
                </span>
                {sheet.hpTemp > 0 && (
                  <span className="text-sky-300">+{sheet.hpTemp}</span>
                )}
              </div>
              <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className={cn(
                    "h-full transition-all",
                    hpPercent <= 25
                      ? "bg-rose-500"
                      : hpPercent <= 60
                        ? "bg-amber-400"
                        : "bg-emerald-400",
                  )}
                  style={{ width: `${hpPercent}%` }}
                />
              </div>
            </div>
          </div>

          {/* Badges de Estado: Exaustão, Concentração (clicável p/ encerrar), Heroic Inspiration */}
          {sheet.exhaustion > 0 && (
            <span className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 font-mono text-[11px] font-bold text-rose-200">
              Exaustão {sheet.exhaustion} ({sheet.exhaustion * -2})
            </span>
          )}

          {sheet.isConcentrating && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-200">
              <Zap className="h-3 w-3" aria-hidden="true" />
              <span>{sheet.concentratingSpellName ?? "Concentrando"}</span>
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
                className="ml-0.5 cursor-pointer rounded p-0.5 text-amber-300 hover:bg-amber-500/25 hover:text-rose-200"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </span>
          )}

          <button
            type="button"
            onClick={() =>
              updateCharacterSheet(charId, (prev) => ({
                ...prev,
                heroicInspiration: !prev.heroicInspiration,
              }))
            }
            title="Alternar Heroic Inspiration"
            className={cn(
              "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors",
              sheet.heroicInspiration
                ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                : "border-slate-800 bg-slate-900 text-slate-500",
            )}
          >
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            Inspiration
          </button>
        </div>

        {/* Economia de Ação do Turno */}
        <div
          role="group"
          aria-label="Economia de ação do turno"
          className="flex flex-wrap items-center gap-1.5"
        >
          {ECONOMY_SLOTS.map((slot) => {
            const used = sheet.actionEconomy[slot.key];
            return (
              <label
                key={slot.key}
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors",
                  used
                    ? slot.activeClass
                    : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200",
                )}
              >
                <input
                  type="checkbox"
                  checked={used}
                  onChange={() => toggleActionSlot(charId, slot.key)}
                  className="h-3 w-3 accent-amber-400"
                />
                <span className={cn(used && "line-through opacity-80")}>
                  {slot.label}
                </span>
              </label>
            );
          })}

          <button
            type="button"
            onClick={() => resetTurnEconomy(charId)}
            title="Iniciar novo turno e liberar Ação, Ação Bônus, Reação e Nick"
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Novo Turno
          </button>
        </div>
      </div>

      {/* Linha Inferior: Armas Equipadas, Magias, Poção 2024, Iniciativa e Perícias Favoritas */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 pt-2">
        {sheet.weapons.map((weapon) => {
          const WeaponIcon = WEAPON_CATEGORY_ICON[weapon.category];
          const stats = buildWeaponAttackStats(sheet, weapon);
          return (
            <button
              key={weapon.id}
              type="button"
              onClick={() => rollWeaponAttack(charId, weapon)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-100 transition-colors hover:border-amber-500/50 hover:bg-slate-800"
            >
              <WeaponIcon
                className="h-3.5 w-3.5 text-amber-400"
                aria-hidden="true"
              />
              <span>{weapon.name}</span>
              <span className="font-mono text-[11px] font-bold text-amber-300">
                {stats.totalAttackBonus >= 0
                  ? `+${stats.totalAttackBonus}`
                  : stats.totalAttackBonus}
              </span>
              {weapon.weaponMastery && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  {weapon.weaponMastery}
                </span>
              )}
            </button>
          );
        })}

        {/* Magias preparadas rápidas (até 4 na barra, com indicação de área automática) */}
        {sheet.spellcasting.spells.slice(0, 4).map((spell) => (
          <button
            key={spell.id}
            type="button"
            onClick={() => castPreparedSpell(charId, spell)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-950/25 px-2.5 py-1 text-xs font-medium text-sky-200 transition-colors hover:bg-sky-900/40"
          >
            <WandSparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{spell.name}</span>
            {spell.areaTemplate && (
              <span className="rounded bg-amber-500/20 px-1 py-0.2 font-mono text-[9px] font-bold text-amber-300">
                {spell.areaTemplate.kind}
              </span>
            )}
          </button>
        ))}

        {/* Poção de Cura (Regra 2024: Ação Bônus 2d4 + 2) */}
        <button
          type="button"
          onClick={() => drinkHealingPotionBonusAction(charId)}
          title="Regra D&D 2024: Beber Poção de Cura usa Ação Bônus e recupera 2d4 + 2 PV"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-950/25 px-2.5 py-1 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-900/40"
        >
          <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
          Poção (Ação Bônus)
        </button>

        <button
          type="button"
          onClick={() => rollInitiative(charId)}
          title="Rolar Iniciativa e registrar automaticamente na Ordem de Turno (Turn Order)"
          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-bold text-amber-200 hover:bg-amber-500/20"
        >
          <Swords className="h-3 w-3 text-amber-400" aria-hidden="true" />
          Iniciativa
        </button>

        {/* Perícias favoritas fixadas na ficha */}
        {sheet.favoriteSkills.map((skillKey) => {
          const meta = SKILLS_PT_BR[skillKey];
          const bonus = calculateSkillBonus({
            skill: skillKey,
            abilityScores: sheet.abilityScores,
            level: sheet.level,
            rank: sheet.skills[skillKey] ?? "none",
          });
          return (
            <button
              key={skillKey}
              type="button"
              onClick={() => rollSkillCheck(charId, skillKey, "public")}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-xs text-slate-300 hover:border-sky-500/40 hover:text-slate-100"
            >
              <span>{meta.name}</span>
              <span className="font-mono text-[11px] font-bold text-sky-300">
                {bonus >= 0 ? `+${bonus}` : bonus}
              </span>
            </button>
          );
        })}

        {sheet.favoriteSkills.includes("stealth") && (
          <button
            type="button"
            onClick={() => rollSkillCheck(charId, "stealth", "blind")}
            title="Rolar Furtividade Cega enviada apenas ao Mestre (/blind)"
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-purple-500/35 bg-purple-950/30 px-2.5 py-1 text-xs font-semibold text-purple-200 hover:bg-purple-900/40"
          >
            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
            Furtividade Cega
          </button>
        )}
      </div>
    </section>
  );
}
