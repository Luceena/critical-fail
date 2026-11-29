"use client";

import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import {
  Backpack,
  Download,
  EyeOff,
  Flame,
  Heart,
  Moon,
  Plus,
  Skull,
  Sparkles,
  Star,
  Swords,
  Tent,
  Trash2,
  Upload,
  WandSparkles,
  X,
  Zap,
} from "lucide-react";
import {
  ABILITIES_PT_BR,
  ABILITY_KEYS,
  MAX_ATTUNED_ITEMS,
  SKILLS_PT_BR,
  SKILL_KEYS,
  WEAPON_MASTERIES,
  buildWeaponAttackStats,
  calculateInitiativeBonus,
  calculateSavingThrowBonus,
  calculateSkillBonus,
  calculateSpellcastingStats,
  countAttunedItems,
  formatDistance,
  getAbilityModifier,
  getEffectiveSpeedFeet,
  getProficiencyBonus,
  performD20Test,
  serializeCharacterSheetToJson,
  type AreaShapeKind,
} from "@/engine";
import { cn } from "@/lib/utils";
import {
  useCharacterStore,
  usePreferencesStore,
  useRoomStore,
  useVisibleCharacters,
} from "@/store";
import { CharacterOwnerSelect } from "./CharacterOwnerSelect";
import { NoCharacterState } from "./NoCharacterState";
import type {
  AbilityKey,
  CharacterClassKey,
  ExhaustionLevel,
  ProficiencyRank,
  RollMode,
  SpellCircle,
  WeaponCategory,
  WeaponMastery,
} from "@/types";
import {
  CLASS_VISUAL_MAP,
  WEAPON_CATEGORY_ICON,
  WEAPON_CATEGORY_LABELS_PT_BR,
} from "./semanticIcons";

type DrawerTab = "abilities" | "combat" | "spells" | "inventory" | "features";

const DRAWER_TABS: ReadonlyArray<{ id: DrawerTab; label: string }> = [
  { id: "abilities", label: "Atributos & Perícias" },
  { id: "combat", label: "Ataques & Mastery" },
  { id: "spells", label: "Conjuração" },
  { id: "inventory", label: "Inventário & Attunement" },
  { id: "features", label: "Features & Talentos" },
];

const PROFICIENCY_RANK_OPTIONS: ReadonlyArray<{
  value: ProficiencyRank;
  label: string;
}> = [
  { value: "none", label: "—" },
  { value: "half", label: "½ Prof" },
  { value: "proficient", label: "Prof" },
  { value: "expertise", label: "Exp (2x)" },
];

const WEAPON_MASTERY_LIST: readonly WeaponMastery[] = [
  "Cleave",
  "Graze",
  "Nick",
  "Push",
  "Sap",
  "Slow",
  "Topple",
  "Vex",
];

const SPELL_CIRCLES: readonly SpellCircle[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

function formatSigned(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

export function CharacterSheetDrawer() {
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);

  // Jogador no Supabase: só as próprias fichas. Mestre e modo demo: todas.
  const {
    characters,
    activeCharacter,
    isRestricted: onlyOwnCharacters,
  } = useVisibleCharacters();
  const totalCharacterCount = useCharacterStore(
    (state) => state.characters.length,
  );
  const isSheetOpen = useCharacterStore((state) => state.isSheetOpen);
  const sheetRollMode = useCharacterStore((state) => state.sheetRollMode);

  const setActiveCharacter = useCharacterStore(
    (state) => state.setActiveCharacter,
  );
  const closeSheet = useCharacterStore((state) => state.closeSheet);
  const setSheetRollMode = useCharacterStore((state) => state.setSheetRollMode);
  const updateCharacterSheet = useCharacterStore(
    (state) => state.updateCharacterSheet,
  );
  const createNewCharacter = useCharacterStore(
    (state) => state.createNewCharacter,
  );
  const importCharacterJson = useCharacterStore(
    (state) => state.importCharacterJson,
  );
  const deleteCharacter = useCharacterStore((state) => state.deleteCharacter);

  const rollAbilityCheck = useCharacterStore((state) => state.rollAbilityCheck);
  const rollSavingThrow = useCharacterStore((state) => state.rollSavingThrow);
  const rollConcentrationSave = useCharacterStore(
    (state) => state.rollConcentrationSave,
  );
  const rollSkillCheck = useCharacterStore((state) => state.rollSkillCheck);
  const rollInitiative = useCharacterStore((state) => state.rollInitiative);
  const rollWeaponAttack = useCharacterStore((state) => state.rollWeaponAttack);
  const castPreparedSpell = useCharacterStore(
    (state) => state.castPreparedSpell,
  );
  const inflictDamageToCharacter = useCharacterStore(
    (state) => state.inflictDamageToCharacter,
  );
  const healCharacter = useCharacterStore((state) => state.healCharacter);
  const grantTempHpToCharacter = useCharacterStore(
    (state) => state.grantTempHpToCharacter,
  );
  const takeShortRest = useCharacterStore((state) => state.takeShortRest);
  const takeLongRest = useCharacterStore((state) => state.takeLongRest);

  const sendChatMessage = useRoomStore((state) => state.sendChatMessage);
  const sendRoll = useRoomStore((state) => state.sendRoll);
  const rollDamageFromCard = useRoomStore((state) => state.rollDamageFromCard);

  const [activeTab, setActiveTab] = useState<DrawerTab>("abilities");
  const [hpDeltaInput, setHpDeltaInput] = useState("8");
  const [shortRestDice, setShortRestDice] = useState(1);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  // Estado local de formulários de adição rápida
  const [newWeaponName, setNewWeaponName] = useState("");
  const [newWeaponCat, setNewWeaponCat] = useState<WeaponCategory>("sword");
  const [newWeaponAbility, setNewWeaponAbility] = useState<AbilityKey>("str");
  const [newWeaponDamage, setNewWeaponDamage] = useState("1d8[slashing]");
  const [newWeaponBonus, setNewWeaponBonus] = useState(0);
  const [newWeaponRange, setNewWeaponRange] = useState(5);
  const [newWeaponMastery, setNewWeaponMastery] = useState<WeaponMastery | "">(
    "Sap",
  );
  const [newWeaponNick, setNewWeaponNick] = useState(false);

  const [newSpellName, setNewSpellName] = useState("");
  const [newSpellLevel, setNewSpellLevel] = useState<0 | SpellCircle>(1);
  const [newSpellDamage, setNewSpellDamage] = useState("");
  const [newSpellConc, setNewSpellConc] = useState(false);
  const [newSpellAttack, setNewSpellAttack] = useState(false);
  const [newSpellAreaKind, setNewSpellAreaKind] = useState<AreaShapeKind | "">(
    "",
  );
  const [newSpellAreaSize, setNewSpellAreaSize] = useState<number>(15);
  const [newSpellAreaColor, setNewSpellAreaColor] = useState<string>("#f97316");

  const [newItemName, setNewItemName] = useState("");
  const [newItemAttune, setNewItemAttune] = useState(false);

  const [newFeatName, setNewFeatName] = useState("");
  const [newFeatOrigin, setNewFeatOrigin] = useState("");
  const [newFeatSummary, setNewFeatSummary] = useState("");

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isSheetOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeSheet();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSheetOpen, closeSheet]);

  if (!isSheetOpen) {
    return null;
  }

  const activeChar = activeCharacter;

  if (!activeChar) {
    if (!onlyOwnCharacters) {
      return null;
    }
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Fichas de personagem"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs"
      >
        <button
          type="button"
          aria-label="Fechar"
          onClick={closeSheet}
          className="absolute inset-0 cursor-default"
        />
        <NoCharacterState className="relative" />
      </div>
    );
  }

  const { sheet } = activeChar;
  const charId = activeChar.id;
  const classTheme = CLASS_VISUAL_MAP[sheet.classKey];
  const ClassIcon = classTheme.icon;
  const profBonus = getProficiencyBonus(sheet.level);
  const effectiveSpeedFeet = getEffectiveSpeedFeet(
    sheet.speedFeet,
    sheet.exhaustion,
  );
  const initiativeBonus = calculateInitiativeBonus(sheet);
  const spellStats = calculateSpellcastingStats(sheet);
  const attunedCount = countAttunedItems(sheet);

  const parsedHpDelta = Math.max(0, Math.trunc(Number(hpDeltaInput) || 0));

  const handleExportJson = () => {
    const content = serializeCharacterSheetToJson(sheet);
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${sheet.name.toLowerCase().replace(/\s+/g, "-")}-55e.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const imported = importCharacterJson(text);
      setImportFeedback(`Ficha "${imported.sheet.name}" importada com sucesso!`);
    } catch (err) {
      setImportFeedback(
        err instanceof Error ? err.message : "Erro ao importar arquivo JSON.",
      );
    } finally {
      event.target.value = "";
    }
  };

  const handleRollDeathSave = () => {
    const test = performD20Test({
      kind: "saving_throw",
      abilityModifier: 0,
      exhaustion: sheet.exhaustion,
      target: 10,
    });

    sendRoll({
      expression: test.roll.expression,
      visibility: "public",
      authorOverrideName: sheet.name,
      flavor: "Salvaguarda contra a Morte (CD 10)",
      precomputedRoll: test.roll,
      d20Test: {
        kind: "saving_throw",
        rollMode: test.rollMode,
        exhaustion: test.exhaustion,
        exhaustionPenalty: test.exhaustionPenalty,
        target: 10,
        succeeded: test.succeeded,
      },
    });

    updateCharacterSheet(charId, (prev) => {
      if (test.isCriticalSuccess) {
        return {
          ...prev,
          hpCurrent: 1,
          deathSaves: { successes: 0, failures: 0 },
        };
      }
      if (test.isCriticalFailure) {
        const nextFail = Math.min(3, prev.deathSaves.failures + 2) as
          | 0
          | 1
          | 2
          | 3;
        return {
          ...prev,
          deathSaves: { ...prev.deathSaves, failures: nextFail },
        };
      }
      if ((test.total ?? 0) >= 10) {
        const nextSucc = Math.min(3, prev.deathSaves.successes + 1) as
          | 0
          | 1
          | 2
          | 3;
        return {
          ...prev,
          deathSaves: { ...prev.deathSaves, successes: nextSucc },
        };
      }
      const nextFail = Math.min(3, prev.deathSaves.failures + 1) as
        | 0
        | 1
        | 2
        | 3;
      return {
        ...prev,
        deathSaves: { ...prev.deathSaves, failures: nextFail },
      };
    });
  };

  const handleAddWeapon = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newWeaponName.trim()) {
      return;
    }
    updateCharacterSheet(charId, (prev) => ({
      ...prev,
      weapons: [
        ...prev.weapons,
        {
          id: crypto.randomUUID(),
          name: newWeaponName.trim(),
          category: newWeaponCat,
          ability: newWeaponAbility,
          proficient: true,
          magicBonus: newWeaponBonus,
          damageFormula: newWeaponDamage.trim() || "1d6[slashing]",
          rangeFeet: Math.max(5, newWeaponRange),
          ...(newWeaponMastery ? { weaponMastery: newWeaponMastery } : {}),
          ...(newWeaponNick ? { isNickWeapon: true } : {}),
        },
      ],
    }));
    setNewWeaponName("");
  };

  const handleAddSpell = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newSpellName.trim()) {
      return;
    }
    updateCharacterSheet(charId, (prev) => ({
      ...prev,
      spellcasting: {
        ...prev.spellcasting,
        ability: prev.spellcasting.ability ?? "int",
        spells: [
          ...prev.spellcasting.spells,
          {
            id: crypto.randomUUID(),
            name: newSpellName.trim(),
            level: newSpellLevel,
            concentration: newSpellConc,
            isAttackRoll: newSpellAttack,
            ...(newSpellDamage.trim()
              ? { damageFormula: newSpellDamage.trim() }
              : {}),
            ...(newSpellAreaKind
              ? {
                  areaTemplate: {
                    kind: newSpellAreaKind,
                    sizeFeet: Math.max(5, newSpellAreaSize),
                    color: newSpellAreaColor,
                  },
                }
              : {}),
            rangeFeet: 60,
          },
        ],
      },
    }));
    setNewSpellName("");
    setNewSpellDamage("");
    setNewSpellAreaKind("");
  };

  const handleAddItem = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newItemName.trim()) {
      return;
    }
    updateCharacterSheet(charId, (prev) => {
      const canAttuneNow =
        newItemAttune && countAttunedItems(prev) < MAX_ATTUNED_ITEMS;
      return {
        ...prev,
        inventory: [
          ...prev.inventory,
          {
            id: crypto.randomUUID(),
            name: newItemName.trim(),
            quantity: 1,
            equipped: true,
            requiresAttunement: newItemAttune,
            attuned: canAttuneNow,
          },
        ],
      };
    });
    setNewItemName("");
    setNewItemAttune(false);
  };

  const handleAddFeature = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newFeatName.trim()) {
      return;
    }
    updateCharacterSheet(charId, (prev) => ({
      ...prev,
      features: [
        ...prev.features,
        {
          id: crypto.randomUUID(),
          name: newFeatName.trim(),
          originPtBr: newFeatOrigin.trim() || `${prev.className} ${prev.level}`,
          summaryPtBr: newFeatSummary.trim() || "Característica de personagem.",
        },
      ],
    }));
    setNewFeatName("");
    setNewFeatOrigin("");
    setNewFeatSummary("");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Ficha de Personagem: ${sheet.name}`}
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
    >
      {/* Clique no fundo fecha a gaveta */}
      <button
        type="button"
        aria-label="Fechar ficha ao clicar fora"
        onClick={closeSheet}
        className="flex-1 cursor-default"
      />

      <div className="flex h-full w-full max-w-3xl flex-col border-l border-bronze bg-panel text-slate-100 shadow-2xl">
        {/* Topo Fixo: Seletor de Personagem + Importar/Exportar + Modo d20 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/90 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-lg border",
                classTheme.badgeClass,
              )}
            >
              <ClassIcon className="h-4 w-4" aria-hidden="true" />
            </span>

            <select
              aria-label="Selecionar personagem ativo"
              value={charId}
              onChange={(e) => setActiveCharacter(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-bold text-slate-100 focus:border-amber-400 focus:outline-none"
            >
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.sheet.name} ({c.sheet.className} {c.sheet.level})
                </option>
              ))}
            </select>

            <CharacterOwnerSelect characterId={charId} />

            <button
              type="button"
              onClick={() => createNewCharacter()}
              title="Criar novo personagem D&D 5.5e"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-500/40 hover:text-amber-300"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Novo
            </button>

            <button
              type="button"
              onClick={handleExportJson}
              title="Exportar ficha para JSON"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/80 px-2 py-1.5 text-xs text-slate-300 hover:border-slate-700 hover:text-slate-100"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Exportar
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Importar ficha de arquivo JSON"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/80 px-2 py-1.5 text-xs text-slate-300 hover:border-slate-700 hover:text-slate-100"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Importar
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>

          <div className="flex items-center gap-2">
            {/* Modo de rolagem da ficha */}
            <div
              role="group"
              aria-label="Modo de D20 Test da Ficha"
              className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-[11px]"
            >
              {(
                [
                  { id: "normal", label: "Normal" },
                  { id: "advantage", label: "Vant." },
                  { id: "disadvantage", label: "Desv." },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSheetRollMode(m.id as RollMode)}
                  className={cn(
                    "cursor-pointer rounded-md px-2 py-1 font-semibold transition-colors",
                    sheetRollMode === m.id
                      ? m.id === "advantage"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : m.id === "disadvantage"
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-slate-800 text-slate-100"
                      : "text-slate-400 hover:text-slate-200",
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={closeSheet}
              aria-label="Fechar ficha"
              className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:border-slate-700 hover:text-slate-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {importFeedback && (
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900/90 px-4 py-1.5 text-xs text-amber-300">
            <span>{importFeedback}</span>
            <button
              type="button"
              onClick={() => setImportFeedback(null)}
              className="cursor-pointer text-slate-400 hover:text-slate-200"
            >
              ✕
            </button>
          </div>
        )}

        {/* Conteúdo Rolável da Ficha */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
          {/* 1. Identidade Editável */}
          <section className="grid gap-2.5 rounded-xl border border-slate-800/90 bg-slate-900/50 p-3.5 sm:grid-cols-6">
            <label className="sm:col-span-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Nome do Personagem
              </span>
              <input
                type="text"
                value={sheet.name}
                onChange={(e) =>
                  updateCharacterSheet(charId, (prev) => ({
                    ...prev,
                    name: e.target.value,
                  }))
                }
                className="mt-0.5 w-full rounded border border-slate-800 bg-slate-950 px-2.5 py-1 text-sm font-bold text-slate-100 focus:border-amber-400 focus:outline-none"
              />
            </label>

            <label className="sm:col-span-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Espécie
              </span>
              <input
                type="text"
                value={sheet.ancestry}
                onChange={(e) =>
                  updateCharacterSheet(charId, (prev) => ({
                    ...prev,
                    ancestry: e.target.value,
                  }))
                }
                className="mt-0.5 w-full rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
              />
            </label>

            <label className="sm:col-span-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Antecedente
              </span>
              <input
                type="text"
                value={sheet.background}
                onChange={(e) =>
                  updateCharacterSheet(charId, (prev) => ({
                    ...prev,
                    background: e.target.value,
                  }))
                }
                className="mt-0.5 w-full rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
              />
            </label>

            <label className="sm:col-span-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Arquétipo
              </span>
              <select
                value={sheet.classKey}
                onChange={(e) => {
                  const key = e.target.value as CharacterClassKey;
                  updateCharacterSheet(charId, (prev) => ({
                    ...prev,
                    classKey: key,
                    className: CLASS_VISUAL_MAP[key].labelPtBr,
                  }));
                }}
                className="mt-0.5 w-full rounded border border-slate-800 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-amber-400 focus:outline-none"
              >
                {Object.entries(CLASS_VISUAL_MAP).map(([key, val]) => (
                  <option key={key} value={key}>
                    {val.labelPtBr}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-1.5 sm:col-span-1">
              <label>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Nível
                </span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={sheet.level}
                  onChange={(e) => {
                    const lvl = Math.min(
                      20,
                      Math.max(1, Number(e.target.value) || 1),
                    );
                    updateCharacterSheet(charId, (prev) => ({
                      ...prev,
                      level: lvl,
                      hitDiceMax: lvl,
                    }));
                  }}
                  className="mt-0.5 w-full rounded border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-xs font-bold text-amber-300 focus:border-amber-400 focus:outline-none"
                />
              </label>

              <label>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  XP
                </span>
                <input
                  type="number"
                  min={0}
                  value={sheet.xp}
                  onChange={(e) =>
                    updateCharacterSheet(charId, (prev) => ({
                      ...prev,
                      xp: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                  className="mt-0.5 w-full rounded border border-slate-800 bg-slate-950 px-1.5 py-1 font-mono text-xs text-slate-300 focus:border-amber-400 focus:outline-none"
                />
              </label>
            </div>
          </section>

          {/* 2. Defesa, Iniciativa, Deslocamento, PV & Condições 5.5e */}
          <section className="space-y-3 rounded-xl border border-slate-800/90 bg-slate-900/60 p-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-950 p-2.5">
                <span className="text-[10px] font-semibold uppercase text-slate-400">
                  Classe de Armadura
                </span>
                <input
                  type="number"
                  min={1}
                  max={40}
                  aria-label="Classe de Armadura"
                  value={sheet.armorClass}
                  onChange={(e) =>
                    updateCharacterSheet(charId, (prev) => ({
                      ...prev,
                      armorClass: Math.max(1, Number(e.target.value) || 10),
                    }))
                  }
                  className="mt-0.5 w-16 bg-transparent text-center font-mono text-xl font-extrabold text-slate-100 focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => rollInitiative(charId)}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-950 p-2.5 transition-colors hover:border-amber-500/50 hover:bg-slate-900"
              >
                <span className="text-[10px] font-semibold uppercase text-slate-400">
                  Iniciativa (Rolar)
                </span>
                <span className="mt-0.5 font-mono text-xl font-extrabold text-amber-300">
                  {formatSigned(initiativeBonus)}
                </span>
              </button>

              <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-950 p-2.5">
                <span className="text-[10px] font-semibold uppercase text-slate-400">
                  Deslocamento Efetivo
                </span>
                <span className="mt-0.5 font-mono text-lg font-extrabold text-emerald-300">
                  {formatDistance(effectiveSpeedFeet, distanceUnit)}
                </span>
              </div>

              <div className="flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-slate-950 p-2.5">
                <span className="text-[10px] font-semibold uppercase text-slate-400">
                  Bônus Proficiência
                </span>
                <span className="mt-0.5 font-mono text-xl font-extrabold text-sky-300">
                  +{profBonus}
                </span>
              </div>
            </div>

            {/* Gerenciador de PV / PV Temporários / Dano / Cura */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/90 p-3">
              <div className="flex items-center gap-3">
                <Heart
                  className={cn(
                    "h-6 w-6",
                    sheet.hpCurrent === 0
                      ? "text-rose-500"
                      : "text-emerald-400",
                  )}
                  aria-hidden="true"
                />
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-xl font-extrabold text-slate-50">
                      {sheet.hpCurrent}
                    </span>
                    <span className="text-xs text-slate-500">/</span>
                    <input
                      type="number"
                      min={1}
                      aria-label="Pontos de Vida Máximos"
                      value={sheet.hpMax}
                      onChange={(e) => {
                        const nextMax = Math.max(
                          1,
                          Number(e.target.value) || 1,
                        );
                        updateCharacterSheet(charId, (prev) => ({
                          ...prev,
                          hpMax: nextMax,
                          hpCurrent: Math.min(prev.hpCurrent, nextMax),
                        }));
                      }}
                      className="w-14 rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5 font-mono text-sm font-bold text-slate-200 focus:border-amber-400 focus:outline-none"
                    />
                    <span className="text-xs text-slate-400">PV</span>
                    {sheet.hpTemp > 0 && (
                      <span className="rounded bg-sky-500/20 px-2 py-0.5 font-mono text-xs font-bold text-sky-300">
                        +{sheet.hpTemp} Temp
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Dados de Vida: {sheet.hitDiceRemaining}/{sheet.hitDiceMax} (d
                    {sheet.hitDieSides})
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  value={hpDeltaInput}
                  onChange={(e) => setHpDeltaInput(e.target.value)}
                  aria-label="Quantidade de dano, cura ou PV temporários"
                  className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 text-center font-mono text-xs font-bold text-slate-100 focus:border-amber-400 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() =>
                    inflictDamageToCharacter(charId, parsedHpDelta)
                  }
                  className="cursor-pointer rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-xs font-bold text-rose-200 hover:bg-rose-500/25"
                >
                  Dano
                </button>
                <button
                  type="button"
                  onClick={() => healCharacter(charId, parsedHpDelta)}
                  className="cursor-pointer rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/25"
                >
                  Curar
                </button>
                <button
                  type="button"
                  onClick={() => grantTempHpToCharacter(charId, parsedHpDelta)}
                  className="cursor-pointer rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-xs font-bold text-sky-200 hover:bg-sky-500/25"
                >
                  PV Temp
                </button>
              </div>
            </div>

            {/* Salvaguardas contra a Morte quando em 0 PV */}
            {sheet.hpCurrent === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/25 p-3">
                <div className="flex items-center gap-2 text-xs font-bold text-rose-200">
                  <Skull className="h-4 w-4" aria-hidden="true" />
                  <span>
                    Salvaguardas contra a Morte · Sucessos:{" "}
                    {sheet.deathSaves.successes}/3 · Falhas:{" "}
                    {sheet.deathSaves.failures}/3
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleRollDeathSave}
                  className="cursor-pointer rounded-lg bg-rose-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-rose-400"
                >
                  Rolar Save de Morte
                </button>
              </div>
            )}

            {/* Condições 5.5e: Exaustão, Heroic Inspiration e Concentração */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5">
                <span className="text-slate-400">Exaustão (5.5e):</span>
                <select
                  value={sheet.exhaustion}
                  onChange={(e) =>
                    updateCharacterSheet(charId, (prev) => ({
                      ...prev,
                      exhaustion: Number(e.target.value) as ExhaustionLevel,
                    }))
                  }
                  className="bg-transparent font-mono font-bold text-amber-300 focus:outline-none"
                >
                  {([0, 1, 2, 3, 4, 5, 6] as const).map((lvl) => (
                    <option key={lvl} value={lvl} className="bg-slate-950">
                      Nível {lvl}{" "}
                      {lvl === 6
                        ? "(Morte)"
                        : lvl > 0
                          ? `(${lvl * -2} D20 / -${lvl * 5} ft)`
                          : ""}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() =>
                  updateCharacterSheet(charId, (prev) => ({
                    ...prev,
                    heroicInspiration: !prev.heroicInspiration,
                  }))
                }
                className={cn(
                  "inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold transition-colors",
                  sheet.heroicInspiration
                    ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                    : "border-slate-800 bg-slate-950 text-slate-400",
                )}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Heroic Inspiration:{" "}
                {sheet.heroicInspiration ? "Ativa" : "Inativa"}
              </button>

              <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1">
                <input
                  type="checkbox"
                  id="conc-toggle"
                  checked={sheet.isConcentrating}
                  onChange={(e) =>
                    updateCharacterSheet(charId, (prev) => ({
                      ...prev,
                      isConcentrating: e.target.checked,
                    }))
                  }
                  className="accent-amber-400"
                />
                <label
                  htmlFor="conc-toggle"
                  className="cursor-pointer font-medium text-slate-300"
                >
                  Concentração:
                </label>
                <input
                  type="text"
                  placeholder="Magia..."
                  value={sheet.concentratingSpellName ?? ""}
                  onChange={(e) =>
                    updateCharacterSheet(charId, (prev) => ({
                      ...prev,
                      concentratingSpellName: e.target.value || undefined,
                    }))
                  }
                  className="w-28 bg-transparent text-xs text-amber-200 placeholder:text-slate-600 focus:outline-none"
                />
                {sheet.isConcentrating && (
                  <button
                    type="button"
                    onClick={() =>
                      rollConcentrationSave(
                        charId,
                        10,
                        sheet.concentratingSpellName,
                      )
                    }
                    title="Testar salvaguarda de Concentração CD 10"
                    className="cursor-pointer rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300 hover:bg-amber-500/30"
                  >
                    CD 10
                  </button>
                )}
              </div>
            </div>

            {/* Descanso Curto e Descanso Longo */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
              <div className="flex items-center gap-1.5">
                <select
                  aria-label="Dados de Vida para Descanso Curto"
                  value={shortRestDice}
                  onChange={(e) => setShortRestDice(Number(e.target.value))}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-slate-200"
                >
                  {Array.from(
                    { length: Math.max(1, sheet.hitDiceRemaining) },
                    (_, idx) => idx + 1,
                  ).map((n) => (
                    <option key={n} value={n}>
                      {n}d{sheet.hitDieSides}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={sheet.hitDiceRemaining === 0}
                  onClick={() => takeShortRest(charId, shortRestDice)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Tent
                    className="h-3.5 w-3.5 text-emerald-400"
                    aria-hidden="true"
                  />
                  Descanso Curto
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => takeLongRest(charId)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-bold text-indigo-200 hover:bg-indigo-500/25"
                >
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                  Descanso Longo (2024)
                </button>

                {totalCharacterCount > 1 && (
                  <button
                    type="button"
                    onClick={() => deleteCharacter(charId)}
                    title="Excluir esta ficha da campanha"
                    className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-slate-800 bg-slate-950 p-1.5 text-slate-500 hover:border-rose-500/40 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Navegação das Abas da Ficha */}
          <nav
            aria-label="Seções da ficha de personagem"
            className="flex flex-wrap gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1"
          >
            {DRAWER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex-1 cursor-pointer rounded-lg px-2.5 py-2 text-xs font-bold transition-colors",
                  activeTab === tab.id
                    ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                    : "text-slate-400 hover:bg-slate-900 hover:text-slate-200",
                )}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* ABA 1: Atributos, Salvaguardas e 18 Perícias */}
          {activeTab === "abilities" && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {ABILITY_KEYS.map((key) => {
                  const meta = ABILITIES_PT_BR[key];
                  const score = sheet.abilityScores[key];
                  const mod = getAbilityModifier(score);
                  const saveBonus = calculateSavingThrowBonus(sheet, key);
                  const saveProf =
                    (sheet.savingThrows[key] ?? "none") !== "none";

                  return (
                    <div
                      key={key}
                      className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/70 p-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-200">
                          {meta.name}
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          aria-label={`Valor de ${meta.name}`}
                          value={score}
                          onChange={(e) => {
                            const val = Math.min(
                              30,
                              Math.max(1, Number(e.target.value) || 10),
                            );
                            updateCharacterSheet(charId, (prev) => ({
                              ...prev,
                              abilityScores: {
                                ...prev.abilityScores,
                                [key]: val,
                              },
                            }));
                          }}
                          className="w-12 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-center font-mono text-xs font-bold text-slate-200"
                        />
                      </div>

                      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => rollAbilityCheck(charId, key)}
                          className="cursor-pointer rounded-lg border border-slate-700 bg-slate-950 py-1.5 text-center transition-colors hover:border-amber-400/50"
                        >
                          <span className="block text-[9px] uppercase text-slate-400">
                            Teste
                          </span>
                          <span className="font-mono text-sm font-extrabold text-amber-300">
                            {formatSigned(mod)}
                          </span>
                        </button>

                        <div className="flex flex-col rounded-lg border border-slate-800 bg-slate-950 p-1">
                          <div className="flex items-center justify-between px-1">
                            <span className="text-[9px] uppercase text-slate-400">
                              Save
                            </span>
                            <input
                              type="checkbox"
                              checked={saveProf}
                              title="Proficiente na salvaguarda"
                              onChange={(e) =>
                                updateCharacterSheet(charId, (prev) => ({
                                  ...prev,
                                  savingThrows: {
                                    ...prev.savingThrows,
                                    [key]: e.target.checked
                                      ? "proficient"
                                      : "none",
                                  },
                                }))
                              }
                              className="h-3 w-3 accent-emerald-400"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => rollSavingThrow(charId, key)}
                            className="cursor-pointer text-center font-mono text-sm font-extrabold text-emerald-300 hover:underline"
                          >
                            {formatSigned(saveBonus)}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Lista das 18 Perícias em PT-BR */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5">
                <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                  18 Perícias Oficiais (Clique para Rolar)
                </h3>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {SKILL_KEYS.map((skillKey) => {
                    const meta = SKILLS_PT_BR[skillKey];
                    const rank = sheet.skills[skillKey] ?? "none";
                    const bonus = calculateSkillBonus({
                      skill: skillKey,
                      abilityScores: sheet.abilityScores,
                      level: sheet.level,
                      rank,
                    });
                    const isFav = sheet.favoriteSkills.includes(skillKey);

                    return (
                      <div
                        key={skillKey}
                        className="flex items-center justify-between gap-1.5 rounded-lg border border-slate-800/80 bg-slate-950/80 px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateCharacterSheet(charId, (prev) => ({
                                ...prev,
                                favoriteSkills: prev.favoriteSkills.includes(
                                  skillKey,
                                )
                                  ? prev.favoriteSkills.filter(
                                      (k) => k !== skillKey,
                                    )
                                  : [...prev.favoriteSkills, skillKey],
                              }))
                            }
                            title="Fixar/remover perícia na Action Bar"
                            className={cn(
                              "cursor-pointer",
                              isFav
                                ? "text-amber-400"
                                : "text-slate-600 hover:text-slate-400",
                            )}
                          >
                            <Star
                              className={cn(
                                "h-3.5 w-3.5",
                                isFav && "fill-current",
                              )}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              rollSkillCheck(charId, skillKey, "public")
                            }
                            className="cursor-pointer truncate text-left text-xs font-medium text-slate-200 hover:text-amber-300"
                          >
                            {meta.name}{" "}
                            <span className="font-mono text-[10px] text-slate-500">
                              ({ABILITIES_PT_BR[meta.ability].abbr})
                            </span>
                          </button>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <select
                            aria-label={`Proficiência em ${meta.name}`}
                            value={rank}
                            onChange={(e) =>
                              updateCharacterSheet(charId, (prev) => ({
                                ...prev,
                                skills: {
                                  ...prev.skills,
                                  [skillKey]: e.target.value as ProficiencyRank,
                                },
                              }))
                            }
                            className="rounded border border-slate-800 bg-slate-900 px-1 py-0.5 text-[10px] text-slate-300"
                          >
                            {PROFICIENCY_RANK_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() =>
                              rollSkillCheck(charId, skillKey, "public")
                            }
                            className="min-w-[34px] cursor-pointer rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs font-bold text-amber-300 hover:bg-amber-500/25"
                          >
                            {formatSigned(bonus)}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              rollSkillCheck(charId, skillKey, "blind")
                            }
                            title={`Rolar ${meta.name} em modo Cego (/blind)`}
                            className="cursor-pointer rounded p-1 text-purple-400 hover:bg-purple-500/20"
                          >
                            <EyeOff className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ABA 2: Ataques & Weapon Mastery */}
          {activeTab === "combat" && (
            <div className="space-y-4">
              <div className="space-y-3">
                {sheet.weapons.map((weapon) => {
                  const WeaponIcon = WEAPON_CATEGORY_ICON[weapon.category];
                  const stats = buildWeaponAttackStats(sheet, weapon);
                  const masteryMeta = weapon.weaponMastery
                    ? WEAPON_MASTERIES[weapon.weaponMastery]
                    : null;

                  return (
                    <div
                      key={weapon.id}
                      className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-slate-950 text-amber-300">
                            <WeaponIcon
                              className="h-4 w-4"
                              aria-hidden="true"
                            />
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <h4 className="text-sm font-bold text-slate-100">
                                {weapon.name}
                              </h4>
                              {weapon.isNickWeapon && (
                                <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                                  Nick
                                </span>
                              )}
                            </div>
                            <p className="font-mono text-[11px] text-slate-400">
                              Acerto:{" "}
                              <strong className="text-amber-300">
                                {formatSigned(stats.totalAttackBonus)}
                              </strong>{" "}
                              · Dano:{" "}
                              <strong className="text-emerald-300">
                                {stats.resolvedDamageFormula}
                              </strong>
                              {weapon.rangeFeet !== undefined && (
                                <>
                                  {" "}
                                  · Alcance:{" "}
                                  {formatDistance(
                                    weapon.rangeFeet,
                                    distanceUnit,
                                  )}
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => rollWeaponAttack(charId, weapon)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
                          >
                            <Swords
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            Atacar
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              rollDamageFromCard(
                                stats.resolvedDamageFormula,
                                false,
                                "public",
                                weapon.name,
                              )
                            }
                            className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                          >
                            Dano
                          </button>

                          {stats.grazeDamage !== null && (
                            <button
                              type="button"
                              onClick={() =>
                                sendChatMessage(
                                  `⚔️ Weapon Mastery (Graze) — ${sheet.name} errou o ataque com ${weapon.name}, mas causa automaticamente ${stats.grazeDamage} de dano!`,
                                  "public",
                                )
                              }
                              className="cursor-pointer rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 font-mono text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
                            >
                              Graze ({stats.grazeDamage})
                            </button>
                          )}

                          {stats.toppleSaveDc !== null && (
                            <button
                              type="button"
                              onClick={() =>
                                sendChatMessage(
                                  `🔨 Weapon Mastery (Topple) — Alvo atingido por ${weapon.name} de ${sheet.name} deve passar em Salvaguarda de Constituição CD ${stats.toppleSaveDc} ou ficará Caído (Prone)!`,
                                  "public",
                                )
                              }
                              className="cursor-pointer rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1.5 font-mono text-xs font-bold text-amber-300 hover:bg-amber-500/25"
                            >
                              Topple (CD {stats.toppleSaveDc})
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              updateCharacterSheet(charId, (prev) => ({
                                ...prev,
                                weapons: prev.weapons.filter(
                                  (w) => w.id !== weapon.id,
                                ),
                              }))
                            }
                            aria-label={`Remover ${weapon.name}`}
                            className="cursor-pointer rounded-lg p-1.5 text-slate-500 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {masteryMeta && (
                        <p className="mt-2 rounded-lg border border-emerald-500/20 bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-slate-300">
                          <strong className="font-mono text-emerald-300">
                            Weapon Mastery: {masteryMeta.name}
                          </strong>{" "}
                          — {masteryMeta.summaryPtBr}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Formulário: Adicionar Arma */}
              <form
                onSubmit={handleAddWeapon}
                className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5"
              >
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Adicionar Arma / Ataque
                </h4>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  <input
                    type="text"
                    placeholder="Nome (ex.: Alabarda)"
                    value={newWeaponName}
                    onChange={(e) => setNewWeaponName(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />

                  <select
                    value={newWeaponCat}
                    onChange={(e) =>
                      setNewWeaponCat(e.target.value as WeaponCategory)
                    }
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    {Object.entries(WEAPON_CATEGORY_LABELS_PT_BR).map(
                      ([cat, label]) => (
                        <option key={cat} value={cat}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>

                  <select
                    value={newWeaponAbility}
                    onChange={(e) =>
                      setNewWeaponAbility(e.target.value as AbilityKey)
                    }
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    {ABILITY_KEYS.map((ab) => (
                      <option key={ab} value={ab}>
                        {ABILITIES_PT_BR[ab].name} ({ABILITIES_PT_BR[ab].abbr})
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    placeholder="Dano base (ex.: 1d10[slashing])"
                    value={newWeaponDamage}
                    onChange={(e) => setNewWeaponDamage(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
                  />

                  <select
                    value={newWeaponMastery}
                    onChange={(e) =>
                      setNewWeaponMastery(e.target.value as WeaponMastery | "")
                    }
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <option value="">Sem Weapon Mastery</option>
                    {WEAPON_MASTERY_LIST.map((wm) => (
                      <option key={wm} value={wm}>
                        Weapon Mastery: {wm}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      max={3}
                      value={newWeaponBonus}
                      onChange={(e) =>
                        setNewWeaponBonus(Number(e.target.value) || 0)
                      }
                      title="Bônus Mágico (+0 a +3)"
                      className="w-14 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-200"
                    />
                    <input
                      type="number"
                      min={5}
                      step={5}
                      value={newWeaponRange}
                      onChange={(e) =>
                        setNewWeaponRange(Number(e.target.value) || 5)
                      }
                      title="Alcance em pés (ft)"
                      className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-slate-200"
                    />
                    <label className="inline-flex items-center gap-1 text-xs text-slate-300">
                      <input
                        type="checkbox"
                        checked={newWeaponNick}
                        onChange={(e) => setNewWeaponNick(e.target.checked)}
                      />
                      Nick
                    </label>
                  </div>
                </div>

                <button
                  type="submit"
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Salvar Arma
                </button>
              </form>
            </div>
          )}

          {/* ABA 3: Conjuração */}
          {activeTab === "spells" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3.5">
                <label className="flex items-center gap-2 text-xs">
                  <span className="text-slate-400">
                    Atributo de Conjuração:
                  </span>
                  <select
                    value={sheet.spellcasting.ability ?? ""}
                    onChange={(e) =>
                      updateCharacterSheet(charId, (prev) => ({
                        ...prev,
                        spellcasting: {
                          ...prev.spellcasting,
                          ability: e.target.value
                            ? (e.target.value as AbilityKey)
                            : null,
                        },
                      }))
                    }
                    className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-semibold text-slate-200"
                  >
                    <option value="">Não Conjurador</option>
                    <option value="int">Inteligência (INT)</option>
                    <option value="wis">Sabedoria (SAB)</option>
                    <option value="cha">Carisma (CAR)</option>
                  </select>
                </label>

                {spellStats && (
                  <div className="flex items-center gap-3 font-mono text-xs">
                    <span className="rounded border border-slate-800 bg-slate-950 px-2.5 py-1 text-sky-300">
                      CD de Magia: <strong>{spellStats.saveDc}</strong>
                    </span>
                    <span className="rounded border border-slate-800 bg-slate-950 px-2.5 py-1 text-amber-300">
                      Ataque Mágico:{" "}
                      <strong>{formatSigned(spellStats.attackBonus)}</strong>
                    </span>
                  </div>
                )}
              </div>

              {/* Espaços de Magia (1º ao 9º Círculo) */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5">
                <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                  Espaços de Magia por Círculo
                </h4>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                  {SPELL_CIRCLES.map((circle) => {
                    const pool = sheet.spellcasting.slots[circle] ?? {
                      used: 0,
                      max: 0,
                    };
                    return (
                      <div
                        key={circle}
                        className="rounded-lg border border-slate-800 bg-slate-950 p-2 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-300">
                            {circle}º Círc.
                          </span>
                          <input
                            type="number"
                            min={0}
                            max={6}
                            value={pool.max}
                            title={`Máximo de slots do ${circle}º círculo`}
                            onChange={(e) => {
                              const max = Math.max(
                                0,
                                Number(e.target.value) || 0,
                              );
                              updateCharacterSheet(charId, (prev) => ({
                                ...prev,
                                spellcasting: {
                                  ...prev.spellcasting,
                                  slots: {
                                    ...prev.spellcasting.slots,
                                    [circle]: {
                                      used: Math.min(pool.used, max),
                                      max,
                                    },
                                  },
                                },
                              }));
                            }}
                            className="w-10 rounded border border-slate-800 bg-slate-900 px-1 text-center font-mono text-[11px] text-slate-300"
                          />
                        </div>
                        {pool.max > 0 && (
                          <div className="mt-1.5 flex items-center justify-between">
                            <span className="font-mono text-[11px] text-sky-300">
                              {pool.max - pool.used}/{pool.max} livres
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateCharacterSheet(charId, (prev) => ({
                                  ...prev,
                                  spellcasting: {
                                    ...prev.spellcasting,
                                    slots: {
                                      ...prev.spellcasting.slots,
                                      [circle]: {
                                        ...pool,
                                        used:
                                          pool.used < pool.max
                                            ? pool.used + 1
                                            : 0,
                                      },
                                    },
                                  },
                                }))
                              }
                              className="cursor-pointer rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-200 hover:bg-slate-700"
                            >
                              {pool.used < pool.max ? "Gastar" : "Reset"}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Lista de Magias Preparadas */}
              <div className="space-y-2">
                {sheet.spellcasting.spells.map((spell) => (
                  <div
                    key={spell.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                          {spell.level === 0
                            ? "Truque"
                            : `${spell.level}º Círculo`}
                        </span>
                        <span className="text-sm font-bold text-slate-100">
                          {spell.name}
                        </span>
                        {spell.concentration && (
                          <span className="rounded border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            Concentração
                          </span>
                        )}
                        {spell.areaTemplate && (
                          <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                            {spell.areaTemplate.kind} ·{" "}
                            {formatDistance(
                              spell.areaTemplate.sizeFeet,
                              distanceUnit,
                            )}
                          </span>
                        )}
                      </div>
                      {spell.summaryPtBr && (
                        <p className="mt-1 text-xs text-slate-400">
                          {spell.summaryPtBr}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => castPreparedSpell(charId, spell)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
                      >
                        <WandSparkles className="h-3.5 w-3.5" />
                        Conjurar
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateCharacterSheet(charId, (prev) => ({
                            ...prev,
                            spellcasting: {
                              ...prev.spellcasting,
                              spells: prev.spellcasting.spells.filter(
                                (s) => s.id !== spell.id,
                              ),
                            },
                          }))
                        }
                        aria-label={`Remover magia ${spell.name}`}
                        className="cursor-pointer p-1 text-slate-500 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Adicionar Magia Preparada */}
              <form
                onSubmit={handleAddSpell}
                className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5"
              >
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Preparar Nova Magia
                </h4>
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    placeholder="Nome da magia"
                    value={newSpellName}
                    onChange={(e) => setNewSpellName(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <select
                    value={newSpellLevel}
                    onChange={(e) =>
                      setNewSpellLevel(
                        Number(e.target.value) as 0 | SpellCircle,
                      )
                    }
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <option value={0}>Truque (Cantrip)</option>
                    {SPELL_CIRCLES.map((c) => (
                      <option key={c} value={c}>
                        {c}º Círculo
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Fórmula opcional (ex.: 3d8[radiant])"
                    value={newSpellDamage}
                    onChange={(e) => setNewSpellDamage(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                  <label className="inline-flex items-center gap-1.5">
                    <span className="text-slate-400">Área no Grid:</span>
                    <select
                      value={newSpellAreaKind}
                      onChange={(e) =>
                        setNewSpellAreaKind(
                          e.target.value as AreaShapeKind | "",
                        )
                      }
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-slate-200"
                    >
                      <option value="">Sem área</option>
                      <option value="Emanation">Emanation</option>
                      <option value="Sphere">Sphere</option>
                      <option value="Cone">Cone</option>
                      <option value="Cube">Cube</option>
                      <option value="Line">Line</option>
                    </select>
                  </label>

                  {newSpellAreaKind && (
                    <>
                      <label className="inline-flex items-center gap-1">
                        <span className="text-slate-400">Tamanho:</span>
                        <select
                          value={newSpellAreaSize}
                          onChange={(e) =>
                            setNewSpellAreaSize(Number(e.target.value))
                          }
                          className="rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-amber-300"
                        >
                          {[5, 10, 15, 20, 30, 60].map((ft) => (
                            <option key={ft} value={ft}>
                              {formatDistance(ft, distanceUnit)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <input
                        type="color"
                        value={newSpellAreaColor}
                        onChange={(e) => setNewSpellAreaColor(e.target.value)}
                        title="Cor da área da magia no grid"
                        className="h-6 w-8 cursor-pointer rounded border border-slate-700 bg-slate-900"
                      />
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={newSpellConc}
                      onChange={(e) => setNewSpellConc(e.target.checked)}
                    />
                    Exige Concentração
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={newSpellAttack}
                      onChange={(e) => setNewSpellAttack(e.target.checked)}
                    />
                    Faz Jogada de Ataque Mágico
                  </label>
                  <button
                    type="submit"
                    className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1 font-bold text-sky-200 hover:bg-sky-500/25"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar Magia
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* ABA 4: Inventário, Moedas e Sintonização (Attunement <= 3) */}
          {activeTab === "inventory" && (
            <div className="space-y-4">
              {/* Moedas */}
              <div className="grid grid-cols-5 gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                {(
                  [
                    { key: "cp", label: "PC (Cobre)" },
                    { key: "sp", label: "PP (Prata)" },
                    { key: "ep", label: "PE (Electro)" },
                    { key: "gp", label: "PO (Ouro)" },
                    { key: "pp", label: "PL (Platina)" },
                  ] as const
                ).map((coin) => (
                  <label key={coin.key} className="text-center">
                    <span className="block text-[10px] font-semibold text-slate-400">
                      {coin.label}
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={sheet.coins[coin.key]}
                      onChange={(e) =>
                        updateCharacterSheet(charId, (prev) => ({
                          ...prev,
                          coins: {
                            ...prev.coins,
                            [coin.key]: Math.max(
                              0,
                              Number(e.target.value) || 0,
                            ),
                          },
                        }))
                      }
                      className="mt-1 w-full rounded border border-slate-700 bg-slate-950 py-1 text-center font-mono text-xs font-bold text-amber-300"
                    />
                  </label>
                ))}
              </div>

              {/* Contador visual de Sintonização (Attunement) */}
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  <span className="font-semibold text-slate-200">
                    Sintonização Mágica (Attunement)
                  </span>
                </div>
                <span
                  className={cn(
                    "rounded-md border px-2 py-0.5 font-mono font-bold",
                    attunedCount >= MAX_ATTUNED_ITEMS
                      ? "border-amber-500/50 bg-amber-500/20 text-amber-200"
                      : "border-slate-700 bg-slate-900 text-emerald-300",
                  )}
                >
                  {attunedCount} / {MAX_ATTUNED_ITEMS} sintonizados
                </span>
              </div>

              {/* Lista de Itens */}
              <div className="space-y-2">
                {sheet.inventory.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <Backpack
                        className="h-4 w-4 text-slate-400"
                        aria-hidden="true"
                      />
                      <span className="font-semibold text-slate-100">
                        {item.name}
                      </span>
                      <span className="font-mono text-slate-400">
                        x{item.quantity}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-slate-300">
                        <input
                          type="checkbox"
                          checked={Boolean(item.attuned)}
                          disabled={
                            !item.attuned && attunedCount >= MAX_ATTUNED_ITEMS
                          }
                          onChange={(e) =>
                            updateCharacterSheet(charId, (prev) => {
                              if (
                                e.target.checked &&
                                countAttunedItems(prev) >= MAX_ATTUNED_ITEMS
                              ) {
                                return prev;
                              }
                              return {
                                ...prev,
                                inventory: prev.inventory.map((it) =>
                                  it.id === item.id
                                    ? { ...it, attuned: e.target.checked }
                                    : it,
                                ),
                              };
                            })
                          }
                          className="accent-amber-400"
                        />
                        Attuned
                      </label>

                      <button
                        type="button"
                        onClick={() =>
                          updateCharacterSheet(charId, (prev) => ({
                            ...prev,
                            inventory: prev.inventory.filter(
                              (it) => it.id !== item.id,
                            ),
                          }))
                        }
                        className="cursor-pointer p-1 text-slate-500 hover:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleAddItem}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3"
              >
                <input
                  type="text"
                  placeholder="Novo item de equipamento..."
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  className="min-w-[180px] flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                />
                <label className="inline-flex items-center gap-1 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={newItemAttune}
                    onChange={(e) => setNewItemAttune(e.target.checked)}
                  />
                  Sintonizar
                </label>
                <button
                  type="submit"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Adicionar
                </button>
              </form>
            </div>
          )}

          {/* ABA 5: Features & Talentos */}
          {activeTab === "features" && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                {sheet.features.map((feat) => (
                  <div
                    key={feat.id}
                    className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-bold text-amber-300">
                          {feat.name}
                        </span>
                        <span className="ml-2 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                          {feat.originPtBr}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            sendChatMessage(
                              `✨ ${sheet.name} usa ${feat.name} (${feat.originPtBr}): ${feat.summaryPtBr}`,
                              "public",
                            )
                          }
                          className="cursor-pointer rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                        >
                          Enviar ao Chat
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateCharacterSheet(charId, (prev) => ({
                              ...prev,
                              features: prev.features.filter(
                                (f) => f.id !== feat.id,
                              ),
                            }))
                          }
                          className="cursor-pointer p-1 text-slate-500 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                      {feat.summaryPtBr}
                    </p>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleAddFeature}
                className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5"
              >
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Adicionar Feature / Talento
                </h4>
                <div className="grid gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    placeholder="Nome (ex.: Alert, Lucky, Bastion Facility)"
                    value={newFeatName}
                    onChange={(e) => setNewFeatName(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <input
                    type="text"
                    placeholder="Origem (ex.: Talento Nível 4)"
                    value={newFeatOrigin}
                    onChange={(e) => setNewFeatOrigin(e.target.value)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <textarea
                  rows={2}
                  placeholder="Resumo mecânico em PT-BR..."
                  value={newFeatSummary}
                  onChange={(e) => setNewFeatSummary(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="submit"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200"
                >
                  <Flame className="h-3.5 w-3.5" />
                  Adicionar Feature
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
