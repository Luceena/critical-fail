"use client";

import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import {
  BookOpenCheck,
  Download,
  EyeOff,
  FileText,
  ImagePlus,
  Lock,
  Plus,
  Send,
  ShieldAlert,
  Skull,
  Swords,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  ABILITIES_PT_BR,
  ABILITY_KEYS,
  formatDistance,
  getAbilityModifier,
  serializeBestiaryToJson,
} from "@/engine";
import { uploadCompressedWebPAsset } from "@/lib/media";
import { cn } from "@/lib/utils";
import {
  useCombatStore,
  usePreferencesStore,
  useRoomStore,
} from "@/store";

type GmTab = "bestiary" | "notes" | "handouts";

export function GmScreenDrawer() {
  const self = useRoomStore((state) => state.self);
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);

  const isGmScreenOpen = useCombatStore((state) => state.isGmScreenOpen);
  const closeGmScreen = useCombatStore((state) => state.closeGmScreen);
  const bestiary = useCombatStore((state) => state.bestiary);
  const gmNotes = useCombatStore((state) => state.gmNotes);
  const handouts = useCombatStore((state) => state.handouts);

  const spawnMonsterToActiveScene = useCombatStore(
    (state) => state.spawnMonsterToActiveScene,
  );
  const rollMonsterAttack = useCombatStore((state) => state.rollMonsterAttack);
  const addCustomMonster = useCombatStore((state) => state.addCustomMonster);
  const importBestiaryJson = useCombatStore(
    (state) => state.importBestiaryJson,
  );
  const deleteMonsterFromBestiary = useCombatStore(
    (state) => state.deleteMonsterFromBestiary,
  );
  const setGmNotes = useCombatStore((state) => state.setGmNotes);
  const createAndShareHandout = useCombatStore(
    (state) => state.createAndShareHandout,
  );
  const shareExistingHandout = useCombatStore(
    (state) => state.shareExistingHandout,
  );
  const closeHandoutForEveryone = useCombatStore(
    (state) => state.closeHandoutForEveryone,
  );

  const [tab, setTab] = useState<GmTab>("bestiary");
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  // Criação rápida de Monstro Customizado
  const [monName, setMonName] = useState("");
  const [monCr, setMonCr] = useState("1");
  const [monAc, setMonAc] = useState(14);
  const [monHp, setMonHp] = useState(28);
  const [monSize, setMonSize] = useState<5 | 10 | 15 | 20>(5);
  const [monAtkName, setMonAtkName] = useState("Garras");
  const [monAtkBonus, setMonAtkBonus] = useState(5);
  const [monAtkDmg, setMonAtkDmg] = useState("2d6[slashing] + 3");

  // Criação de Handout
  const [handoutTitle, setHandoutTitle] = useState("");
  const [handoutText, setHandoutText] = useState("");
  const [handoutFile, setHandoutFile] = useState<File | null>(null);
  const [sendingHandout, setSendingHandout] = useState(false);

  const bestiaryFileRef = useRef<HTMLInputElement | null>(null);

  if (!isGmScreenOpen || self?.role !== "gm") {
    return null;
  }

  const filteredBestiary = bestiary.filter((m) =>
    m.name.toLowerCase().includes(search.toLowerCase()),
  );

  const handleExportBestiary = () => {
    const json = serializeBestiaryToJson(bestiary);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "bestiario-55e.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBestiary = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const imported = importBestiaryJson(text);
      setFeedback(`${imported.length} criatura(s) importada(s) ao Bestiário!`);
    } catch (err) {
      setFeedback(
        err instanceof Error ? err.message : "Falha ao importar JSON.",
      );
    } finally {
      event.target.value = "";
    }
  };

  const handleCreateCustomMonster = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!monName.trim()) {
      return;
    }
    addCustomMonster({
      name: monName.trim(),
      sizeFeet: monSize,
      creatureTypePtBr: "Criatura Customizada",
      challengeRating: monCr,
      armorClass: monAc,
      hpMax: monHp,
      speedFeet: 30,
      abilityScores: {
        str: 16,
        dex: 12,
        con: 14,
        int: 10,
        wis: 10,
        cha: 10,
      },
      color: "#ef4444",
      attacks: [
        {
          id: crypto.randomUUID(),
          name: monAtkName.trim() || "Ataque",
          attackBonus: monAtkBonus,
          reachOrRangeFeet: 5,
          damageFormula: monAtkDmg.trim() || "1d8[slashing] + 3",
        },
      ],
      traitsPtBr: [],
    });
    setMonName("");
    setFeedback("Criatura adicionada ao Bestiário!");
  };

  const handleShareHandout = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!handoutTitle.trim() && !handoutText.trim() && !handoutFile) {
      return;
    }
    setSendingHandout(true);
    try {
      let imageUrl: string | null = null;
      if (handoutFile) {
        imageUrl = await uploadCompressedWebPAsset(handoutFile, "map");
      }
      createAndShareHandout({
        title: handoutTitle || "Pista Revelada",
        content: handoutText,
        imageUrl,
        shareNow: true,
      });
      setHandoutTitle("");
      setHandoutText("");
      setHandoutFile(null);
      setFeedback("Handout transmitido para todas as abas da sala!");
    } finally {
      setSendingHandout(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Escudo do Mestre"
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
    >
      <button
        type="button"
        aria-label="Fechar Escudo do Mestre ao clicar fora"
        onClick={closeGmScreen}
        className="flex-1 cursor-default"
      />

      <div className="flex h-full w-full max-w-2xl flex-col border-l border-amber-500/30 bg-[#080b14] text-slate-100 shadow-2xl">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-sm font-bold text-slate-100">
                Escudo do Mestre · D&amp;D 5.5e
              </h2>
              <p className="text-[11px] text-slate-400">
                Bestiário SRD 5.2, Anotações Secretas e Handouts Sincronizados
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeGmScreen}
            className="cursor-pointer rounded-lg border border-slate-800 bg-slate-900 p-1.5 text-slate-400 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Abas do Escudo do Mestre */}
        <div className="grid grid-cols-3 gap-1 border-b border-slate-800 bg-slate-950/80 p-2 text-xs">
          <button
            type="button"
            onClick={() => setTab("bestiary")}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 font-bold",
              tab === "bestiary"
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                : "text-slate-400 hover:bg-slate-900",
            )}
          >
            <Skull className="h-3.5 w-3.5" />
            Bestiário ({bestiary.length})
          </button>

          <button
            type="button"
            onClick={() => setTab("notes")}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 font-bold",
              tab === "notes"
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                : "text-slate-400 hover:bg-slate-900",
            )}
          >
            <Lock className="h-3.5 w-3.5" />
            Notas Secretas
          </button>

          <button
            type="button"
            onClick={() => setTab("handouts")}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 font-bold",
              tab === "handouts"
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                : "text-slate-400 hover:bg-slate-900",
            )}
          >
            <BookOpenCheck className="h-3.5 w-3.5" />
            Handouts ({handouts.length})
          </button>
        </div>

        {feedback && (
          <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-4 py-1.5 text-xs text-emerald-300">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="cursor-pointer text-slate-400"
            >
              ✕
            </button>
          </div>
        )}

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* ABA 1: Bestiário SRD 5.2 */}
          {tab === "bestiary" && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  placeholder="Filtrar criaturas do Bestiário..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="min-w-[180px] flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleExportBestiary}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Exportar JSON
                </button>
                <button
                  type="button"
                  onClick={() => bestiaryFileRef.current?.click()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Importar JSON
                </button>
                <input
                  ref={bestiaryFileRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportBestiary}
                  className="hidden"
                />
              </div>

              <div className="space-y-3">
                {filteredBestiary.map((monster) => (
                  <article
                    key={monster.id}
                    className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-bold text-amber-200">
                            {monster.name}
                          </h3>
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                            ND {monster.challengeRating}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {monster.creatureTypePtBr} · CA{" "}
                          <strong className="text-slate-200">
                            {monster.armorClass}
                          </strong>{" "}
                          · PV{" "}
                          <strong className="text-emerald-300">
                            {monster.hpMax}
                          </strong>{" "}
                          · Desl.{" "}
                          <strong className="text-amber-300">
                            {formatDistance(monster.speedFeet, distanceUnit)}
                          </strong>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            spawnMonsterToActiveScene(monster, {
                              hiddenFromPlayers: false,
                            })
                          }
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 font-bold text-slate-950 hover:bg-emerald-400"
                        >
                          <Plus className="h-3 w-3" />À Cena
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            spawnMonsterToActiveScene(monster, {
                              hiddenFromPlayers: true,
                            })
                          }
                          title="Adicionar à cena já oculto dos jogadores"
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-purple-500/40 bg-purple-500/15 px-2.5 py-1 font-semibold text-purple-200 hover:bg-purple-500/25"
                        >
                          <EyeOff className="h-3 w-3" />
                          Oculto
                        </button>
                        {bestiary.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              deleteMonsterFromBestiary(monster.id)
                            }
                            className="cursor-pointer p-1 text-slate-500 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Atributos compactos */}
                    <div className="mt-2 grid grid-cols-6 gap-1 rounded-lg border border-slate-800/80 bg-slate-950/70 p-1.5 text-center font-mono text-[10px]">
                      {ABILITY_KEYS.map((ab) => {
                        const sc = monster.abilityScores[ab];
                        const mod = getAbilityModifier(sc);
                        return (
                          <div key={ab}>
                            <span className="block text-slate-500">
                              {ABILITIES_PT_BR[ab].abbr}
                            </span>
                            <span className="font-bold text-slate-200">
                              {sc} ({mod >= 0 ? `+${mod}` : mod})
                            </span>
                          </div>
                        );
                      })}
                    </div>

                    {/* Ataques clicáveis (Público ou /gm) */}
                    <div className="mt-2.5 space-y-1.5">
                      {monster.attacks.map((atk) => (
                        <div
                          key={atk.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5"
                        >
                          <div>
                            <span className="font-bold text-slate-200">
                              {atk.name}
                            </span>{" "}
                            <span className="font-mono text-[11px] text-amber-300">
                              +{atk.attackBonus} · {atk.damageFormula} (
                              {formatDistance(
                                atk.reachOrRangeFeet,
                                distanceUnit,
                              )}
                              )
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                rollMonsterAttack(monster, atk, "public")
                              }
                              className="inline-flex cursor-pointer items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-200 hover:bg-amber-500/30"
                            >
                              <Swords className="h-3 w-3" />
                              Público
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                rollMonsterAttack(monster, atk, "gm_only")
                              }
                              className="inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-slate-300 hover:bg-slate-800"
                            >
                              <Lock className="h-2.5 w-2.5" />
                              /gm
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {monster.traitsPtBr.length > 0 && (
                      <ul className="mt-2 space-y-0.5 text-[11px] text-slate-400">
                        {monster.traitsPtBr.map((trait, i) => (
                          <li key={i}>• {trait}</li>
                        ))}
                      </ul>
                    )}
                  </article>
                ))}
              </div>

              {/* Criador Rápido de Monstro */}
              <form
                onSubmit={handleCreateCustomMonster}
                className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/90 p-3.5 text-xs"
              >
                <h4 className="font-bold uppercase tracking-wider text-slate-300">
                  Criar Monstro Customizado
                </h4>
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    placeholder="Nome (ex.: Mímico Antigo)"
                    value={monName}
                    onChange={(e) => setMonName(e.target.value)}
                    className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                  />
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder="ND"
                      value={monCr}
                      onChange={(e) => setMonCr(e.target.value)}
                      className="w-14 rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-slate-200"
                    />
                    <input
                      type="number"
                      min={1}
                      value={monAc}
                      onChange={(e) => setMonAc(Number(e.target.value) || 12)}
                      title="CA"
                      className="w-16 rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-slate-200"
                    />
                    <input
                      type="number"
                      min={1}
                      value={monHp}
                      onChange={(e) => setMonHp(Number(e.target.value) || 20)}
                      title="PV"
                      className="w-20 rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-slate-200"
                    />
                  </div>
                  <select
                    value={monSize}
                    onChange={(e) =>
                      setMonSize(Number(e.target.value) as 5 | 10 | 15 | 20)
                    }
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-200"
                  >
                    <option value={5}>Médio (5 ft)</option>
                    <option value={10}>Grande (10 ft)</option>
                    <option value={15}>Enorme (15 ft)</option>
                    <option value={20}>Imenso (20 ft)</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Ataque (ex.: Mordida)"
                    value={monAtkName}
                    onChange={(e) => setMonAtkName(e.target.value)}
                    className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-slate-100"
                  />
                  <input
                    type="number"
                    value={monAtkBonus}
                    onChange={(e) => setMonAtkBonus(Number(e.target.value) || 4)}
                    title="Bônus de acerto"
                    className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-200"
                  />
                  <input
                    type="text"
                    placeholder="Dano (ex.: 2d6[piercing] + 3)"
                    value={monAtkDmg}
                    onChange={(e) => setMonAtkDmg(e.target.value)}
                    className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-bold text-amber-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Salvar no Bestiário
                </button>
              </form>
            </>
          )}

          {/* ABA 2: Notas Secretas do Mestre */}
          {tab === "notes" && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 text-xs text-amber-300">
                <FileText className="h-4 w-4" />
                <span>
                  Anotações privadas desta campanha (salvas localmente apenas
                  para o Mestre).
                </span>
              </div>
              <textarea
                rows={18}
                value={gmNotes}
                onChange={(e) => setGmNotes(e.target.value)}
                placeholder="Segredos da masmorra, nomes de NPCs, CDs de armadilhas e ganchos..."
                className="w-full rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-sm leading-relaxed text-slate-200 focus:border-amber-400 focus:outline-none"
              />
            </div>
          )}

          {/* ABA 3: Handouts (Pistas & Ilustrações sincronizadas) */}
          {tab === "handouts" && (
            <div className="space-y-4 text-xs">
              <form
                onSubmit={handleShareHandout}
                className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950 p-3.5"
              >
                <h3 className="font-bold uppercase tracking-wider text-slate-200">
                  Novo Handout (Pista / Ilustração)
                </h3>
                <input
                  type="text"
                  placeholder="Título (ex.: Carta Selada do Barão)"
                  value={handoutTitle}
                  onChange={(e) => setHandoutTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
                />
                <textarea
                  rows={4}
                  placeholder="Texto do documento, enigma ou descrição..."
                  value={handoutText}
                  onChange={(e) => setHandoutText(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-300 hover:border-slate-600">
                    <ImagePlus className="h-3.5 w-3.5 text-amber-400" />
                    <span>
                      {handoutFile
                        ? handoutFile.name
                        : "Anexar Ilustração (WebP automático)"}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) =>
                        setHandoutFile(e.target.files?.[0] ?? null)
                      }
                      className="hidden"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={sendingHandout}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 font-bold text-slate-950 hover:bg-amber-400"
                  >
                    <Send className="h-3.5 w-3.5" />
                    {sendingHandout
                      ? "Comprimindo..."
                      : "Mostrar aos Jogadores"}
                  </button>
                </div>
              </form>

              <div className="flex items-center justify-between">
                <h4 className="font-bold uppercase tracking-wider text-slate-400">
                  Handouts Salvos
                </h4>
                <button
                  type="button"
                  onClick={closeHandoutForEveryone}
                  className="cursor-pointer rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  Recolher Handout na Mesa
                </button>
              </div>

              <div className="space-y-2">
                {handouts.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold text-slate-100">
                        {h.title}
                      </p>
                      <p className="line-clamp-2 text-[11px] text-slate-400">
                        {h.content}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => shareExistingHandout(h.id)}
                      className="shrink-0 cursor-pointer rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-bold text-amber-200 hover:bg-amber-500/25"
                    >
                      Mostrar aos Jogadores
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
