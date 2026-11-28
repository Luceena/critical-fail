"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookUser,
  Check,
  Copy,
  Crown,
  Database,
  Shield,
  ShieldAlert,
  Swords,
  Users,
  WifiOff,
} from "lucide-react";
import { ChatRollerPanel } from "@/components/chat";
import {
  GmScreenDrawer,
  HandoutModal,
  InitiativeTracker,
  PlayerActionBar,
} from "@/components/combat";
import { CharacterSheetDrawer } from "@/components/sheet";
import { TacticalMapStage } from "@/components/vtt/TacticalMapStage";
import { UnitToggle } from "@/components/vtt/UnitToggle";
import { cn } from "@/lib/utils";
import {
  useCharacterStore,
  useCombatStore,
  usePreferencesStore,
  useRoomStore,
  useSceneStore,
} from "@/store";

export function CampaignRoomView({ campaignId }: { campaignId: string }) {
  const campaign = useRoomStore((state) => state.campaign);
  const self = useRoomStore((state) => state.self);
  const participants = useRoomStore((state) => state.participants);
  const runtimeMode = useRoomStore((state) => state.runtimeMode);
  const connectionState = useRoomStore((state) => state.connectionState);
  const joinRoom = useRoomStore((state) => state.joinRoom);
  const setSelfRole = useRoomStore((state) => state.setSelfRole);
  const setSelfDisplayName = useRoomStore((state) => state.setSelfDisplayName);

  const initCampaignCharacters = useCharacterStore(
    (state) => state.initCampaignCharacters,
  );
  const openSheet = useCharacterStore((state) => state.openSheet);
  const initCampaignScenes = useSceneStore((state) => state.initCampaignScenes);
  const initCampaignCombat = useCombatStore(
    (state) => state.initCampaignCombat,
  );
  const openGmScreen = useCombatStore((state) => state.openGmScreen);

  const [copiedCode, setCopiedCode] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");

  useEffect(() => {
    void usePreferencesStore.persist.rehydrate();
    initCampaignCharacters(campaignId);
    initCampaignScenes(campaignId);
    initCampaignCombat(campaignId);
    const cleanup = joinRoom(campaignId);
    return cleanup;
  }, [
    campaignId,
    initCampaignCharacters,
    initCampaignCombat,
    initCampaignScenes,
    joinRoom,
  ]);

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

  return (
    <div className="flex min-h-screen flex-col bg-[#070a12] text-slate-100 lg:h-screen lg:overflow-hidden">
      {/* Barra Superior da Sala */}
      <header className="z-20 shrink-0 border-b border-slate-800/90 bg-[#070a12]/95 px-3 py-2.5 backdrop-blur-md sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Esquerda: Voltar + Nome da Campanha + Convite + Fichas + Escudo do Mestre */}
          <div className="flex flex-wrap items-center gap-2">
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

            <button
              type="button"
              onClick={() => openSheet()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25"
            >
              <BookUser className="h-3.5 w-3.5" aria-hidden="true" />
              Fichas (5.5e)
            </button>

            {self?.role === "gm" && (
              <button
                type="button"
                onClick={openGmScreen}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-purple-500/40 bg-purple-500/15 px-2.5 py-1 text-xs font-semibold text-purple-200 transition-colors hover:bg-purple-500/25"
              >
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                Escudo do Mestre
              </button>
            )}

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

      {/* Corpo Principal da Sala: Iniciativa + Palco Tático Konva + Action Bar + Chat */}
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-3 lg:flex-row">
        <main className="flex min-h-[560px] min-w-0 flex-1 flex-col gap-2">
          {/* Rastreador de Iniciativa & Automação de Dano/Condições */}
          <InitiativeTracker />

          {/* Palco Tático 2D Completo (5 Camadas Konva Client-Only) */}
          <TacticalMapStage />

          {/* Action Bar Viva conectada ao Personagem Ativo */}
          <PlayerActionBar />
        </main>

        {/* Coluna Direita: Painel de Chat & Rolador Contextual */}
        <div className="h-[540px] w-full shrink-0 lg:h-full lg:w-[385px] xl:w-[415px]">
          <ChatRollerPanel />
        </div>
      </div>

      {/* Drawers e Modais Sincronizados */}
      <CharacterSheetDrawer />
      <GmScreenDrawer />
      <HandoutModal />
    </div>
  );
}
