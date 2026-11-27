"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Compass,
  Copy,
  Crown,
  Database,
  EyeOff,
  Shield,
  Swords,
  Users,
  WifiOff,
} from "lucide-react";
import { ChatRollerPanel } from "@/components/chat";
import { TacticalGridPreview } from "@/components/vtt/TacticalGridPreview";
import { UnitToggle } from "@/components/vtt/UnitToggle";
import { FEET_PER_SQUARE, formatDistance, performD20Test } from "@/engine";
import { cn } from "@/lib/utils";
import { usePreferencesStore, useRoomStore } from "@/store";
import type { WeaponMastery } from "@/types";

interface QuickWeaponPreset {
  id: string;
  label: string;
  attackBonus: number;
  damageFormula: string;
  mastery: WeaponMastery;
}

const WEAPON_PRESETS: ReadonlyArray<QuickWeaponPreset> = [
  {
    id: "longsword",
    label: "Espada Longa",
    attackBonus: 6,
    damageFormula: "1d8[slashing] + 4",
    mastery: "Sap",
  },
  {
    id: "warhammer",
    label: "Martelo de Guerra",
    attackBonus: 6,
    damageFormula: "1d10[bludgeoning] + 4",
    mastery: "Push",
  },
  {
    id: "maul",
    label: "Malho Pesado",
    attackBonus: 6,
    damageFormula: "2d6[bludgeoning] + 4",
    mastery: "Topple",
  },
  {
    id: "rapier",
    label: "Rapieira",
    attackBonus: 7,
    damageFormula: "1d8[piercing] + 4",
    mastery: "Vex",
  },
  {
    id: "greatsword",
    label: "Espada Grande",
    attackBonus: 6,
    damageFormula: "2d6[slashing] + 4",
    mastery: "Graze",
  },
];

export function CampaignRoomView({ campaignId }: { campaignId: string }) {
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);

  const campaign = useRoomStore((state) => state.campaign);
  const self = useRoomStore((state) => state.self);
  const participants = useRoomStore((state) => state.participants);
  const runtimeMode = useRoomStore((state) => state.runtimeMode);
  const connectionState = useRoomStore((state) => state.connectionState);
  const joinRoom = useRoomStore((state) => state.joinRoom);
  const setSelfRole = useRoomStore((state) => state.setSelfRole);
  const setSelfDisplayName = useRoomStore((state) => state.setSelfDisplayName);
  const sendRoll = useRoomStore((state) => state.sendRoll);

  const [copiedCode, setCopiedCode] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");

  useEffect(() => {
    void usePreferencesStore.persist.rehydrate();
    const cleanup = joinRoom(campaignId);
    return cleanup;
  }, [campaignId, joinRoom]);

  const handleCopyInvite = async () => {
    const codeToCopy = campaign?.inviteCode ?? campaignId;
    try {
      await navigator.clipboard.writeText(codeToCopy);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignora em ambientes sem permissão de clipboard
    }
  };

  const handleWeaponAttack = (preset: QuickWeaponPreset) => {
    const attack = performD20Test({
      kind: "attack",
      abilityModifier: preset.attackBonus,
    });

    sendRoll({
      expression: attack.roll.expression,
      visibility: "public",
      flavor: `${preset.label} · Ataque`,
      weaponMastery: preset.mastery,
      damageFormula: preset.damageFormula,
      precomputedRoll: attack.roll,
      d20Test: {
        kind: "attack",
        rollMode: attack.rollMode,
        exhaustion: attack.exhaustion,
        exhaustionPenalty: attack.exhaustionPenalty,
      },
    });
  };

  const handleQuickSkillCheck = (
    skillLabel: string,
    modifier: number,
    blind = false,
  ) => {
    const check = performD20Test({
      kind: "ability_check",
      abilityModifier: modifier,
    });

    sendRoll({
      expression: check.roll.expression,
      visibility: blind ? "blind" : "public",
      flavor: `Teste de ${skillLabel}`,
      precomputedRoll: check.roll,
      d20Test: {
        kind: "ability_check",
        rollMode: check.rollMode,
        exhaustion: check.exhaustion,
        exhaustionPenalty: check.exhaustionPenalty,
      },
    });
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#070a12] text-slate-100 lg:h-screen lg:overflow-hidden">
      {/* Barra Superior da Sala */}
      <header className="z-20 shrink-0 border-b border-slate-800/90 bg-[#070a12]/95 px-3 py-2.5 backdrop-blur-md sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Esquerda: Voltar + Nome da Campanha + Convite */}
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Lobby
            </Link>

            <div className="flex items-center gap-2">
              <Swords className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <h1 className="text-sm font-bold tracking-tight text-slate-100 sm:text-base">
                {campaign?.name ?? campaignId}
              </h1>
            </div>

            <button
              type="button"
              onClick={handleCopyInvite}
              title="Copiar código de convite da campanha"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1 font-mono text-xs text-amber-300 transition-colors hover:border-amber-500/40"
            >
              <span>{campaign?.inviteCode ?? "---"}</span>
              {copiedCode ? (
                <Check
                  className="h-3.5 w-3.5 text-emerald-400"
                  aria-hidden="true"
                />
              ) : (
                <Copy
                  className="h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
              )}
            </button>

            {runtimeMode === "supabase" ? (
              <span className="hidden items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] text-emerald-300 xl:inline-flex">
                <Database className="h-3 w-3" aria-hidden="true" />
                Supabase ({connectionState})
              </span>
            ) : (
              <span className="hidden items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] text-sky-300 xl:inline-flex">
                <WifiOff className="h-3 w-3" aria-hidden="true" />
                Demo Multi-Abas
              </span>
            )}
          </div>

          {/* Centro/Direita: Presença Online + Perfil por Aba + Escala */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Avatares / Badges de Presença Online */}
            <div
              aria-label="Participantes online na sala"
              className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1"
            >
              <Users
                className="h-3.5 w-3.5 text-emerald-400"
                aria-hidden="true"
              />
              {participants.map((member) => {
                const isMe = member.memberId === self?.memberId;
                return (
                  <span
                    key={member.memberId}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium",
                      isMe
                        ? "border-slate-600 bg-slate-800 text-slate-100"
                        : "border-slate-800 bg-slate-950/80 text-slate-300",
                    )}
                    title={`${member.displayName} (${member.role === "gm" ? "Mestre" : "Jogador"})${isMe ? " — Esta aba" : ""}`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: member.color }}
                    />
                    {member.role === "gm" && (
                      <Crown
                        className="h-3 w-3 text-amber-400"
                        aria-hidden="true"
                      />
                    )}
                    <span className="max-w-[96px] truncate">
                      {member.displayName}
                    </span>
                    {isMe && (
                      <span className="text-[9px] text-slate-400">(você)</span>
                    )}
                  </span>
                );
              })}
            </div>

            {/* Edição rápida de apelido desta aba */}
            {self &&
              (editingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setSelfDisplayName(draftName);
                    setEditingName(false);
                  }}
                  className="inline-flex items-center gap-1"
                >
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={() => {
                      if (draftName.trim()) {
                        setSelfDisplayName(draftName);
                      }
                      setEditingName(false);
                    }}
                    autoFocus
                    maxLength={24}
                    className="w-28 rounded-md border border-amber-400 bg-slate-950 px-2 py-1 text-xs text-slate-100 focus:outline-none"
                  />
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(self.displayName);
                    setEditingName(true);
                  }}
                  title="Clique para renomear o apelido desta aba"
                  className="cursor-pointer rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 text-xs text-slate-300 hover:border-slate-700 hover:text-slate-100"
                >
                  Nome: <strong>{self.displayName}</strong>
                </button>
              ))}

            {/* Seletor Rápido de Visão / Papel por Aba (Mestre <-> Jogador) */}
            {self && (
              <div
                role="group"
                aria-label="Alternar perfil desta aba"
                className="inline-flex rounded-lg border border-slate-800 bg-slate-900/90 p-1"
              >
                <button
                  type="button"
                  onClick={() => setSelfRole("gm")}
                  aria-pressed={self.role === "gm"}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                    self.role === "gm"
                      ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/50"
                      : "text-slate-400 hover:text-slate-200",
                  )}
                >
                  <Crown className="h-3 w-3" aria-hidden="true" />
                  Mestre
                </button>
                <button
                  type="button"
                  onClick={() => setSelfRole("player")}
                  aria-pressed={self.role === "player"}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                    self.role === "player"
                      ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/50"
                      : "text-slate-400 hover:text-slate-200",
                  )}
                >
                  <Shield className="h-3 w-3" aria-hidden="true" />
                  Jogador
                </button>
              </div>
            )}

            <UnitToggle />
          </div>
        </div>
      </header>

      {/* Corpo Principal da Sala: Tabuleiro Central + Coluna Direita de Chat */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-3 sm:p-4 lg:flex-row">
        {/* Área Central do Tabuleiro */}
        <main className="relative flex min-h-[480px] flex-1 flex-col justify-between overflow-y-auto rounded-2xl border border-slate-800/90 bg-[radial-gradient(ellipse_at_center,#111827_0%,#070a12_75%)] p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                <Compass
                  className="h-4 w-4 text-amber-400"
                  aria-hidden="true"
                />
                Tabuleiro Tático · Cena Ativa
              </h2>
              <p className="text-xs text-slate-400">
                Escala da cena: 1 quadrado ={" "}
                <strong className="font-mono text-amber-300">
                  {formatDistance(FEET_PER_SQUARE, distanceUnit)}
                </strong>
              </p>
            </div>

            <span className="rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-[11px] text-slate-400">
              Visão ativa nesta aba:{" "}
              <strong
                className={
                  self?.role === "gm" ? "text-amber-300" : "text-emerald-300"
                }
              >
                {self?.role === "gm" ? "Mestre do Jogo" : "Jogador"}
              </strong>
            </span>
          </div>

          {/* Prévia Konva Centralizada */}
          <div className="my-6 flex flex-1 items-center justify-center">
            <TacticalGridPreview distanceUnit={distanceUnit} />
          </div>

          {/* Barra Tática de Testes Rápidos (D20 Test + Weapon Mastery) */}
          <section
            aria-label="Atalhos de ações e testes D&D 5.5e"
            className="rounded-xl border border-slate-800/90 bg-slate-950/85 p-3.5 backdrop-blur-sm"
          >
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Atalhos Táticos D&amp;D 5.5e (Envia ao Chat da Sala)
              </span>
              <span className="text-[11px] text-slate-500">
                Teste ataques com Weapon Mastery, dano crítico e rolagens cegas
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {WEAPON_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleWeaponAttack(preset)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-amber-500/40 hover:bg-slate-800"
                >
                  <Swords
                    className="h-3.5 w-3.5 text-amber-400"
                    aria-hidden="true"
                  />
                  <span>{preset.label}</span>
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                    {preset.mastery}
                  </span>
                </button>
              ))}

              <button
                type="button"
                onClick={() => handleQuickSkillCheck("Percepção", 5, false)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-500/40 hover:bg-slate-800"
              >
                Percepção (+5)
              </button>

              <button
                type="button"
                onClick={() => handleQuickSkillCheck("Furtividade", 6, true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-purple-500/35 bg-purple-950/30 px-3 py-1.5 text-xs font-semibold text-purple-200 transition-colors hover:bg-purple-900/40"
              >
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                Furtividade Cega (/blind)
              </button>
            </div>
          </section>
        </main>

        {/* Coluna Direita: Painel de Chat & Rolador Contextual */}
        <div className="h-[560px] w-full shrink-0 lg:h-full lg:w-[390px] xl:w-[420px]">
          <ChatRollerPanel />
        </div>
      </div>
    </div>
  );
}
