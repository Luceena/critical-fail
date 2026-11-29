"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookUser,
  Check,
  Copy,
  Crown,
  Database,
  MessageSquare,
  Settings2,
  Shield,
  WifiOff,
} from "lucide-react";
import { ChatRollerPanel } from "@/components/chat";
import {
  GmScreenDrawer,
  HandoutModal,
  InitiativeRibbon,
  InitiativeTracker,
  PlayerActionBar,
} from "@/components/combat";
import { CharacterSheetDrawer } from "@/components/sheet";
import { TacticalMapStage } from "@/components/vtt/TacticalMapStage";
import { TargetCard } from "@/components/vtt/TargetCard";
import { UnitToggle } from "@/components/vtt/UnitToggle";
import { cn } from "@/lib/utils";
import {
  useCharacterStore,
  useCombatStore,
  usePreferencesStore,
  useRoomStore,
  useSceneStore,
} from "@/store";

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "?";
  }
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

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
  const scenes = useSceneStore((state) => state.scenes);
  const activeSceneId = useSceneStore((state) => state.activeSceneId);
  const initCampaignCombat = useCombatStore(
    (state) => state.initCampaignCombat,
  );
  const encounter = useCombatStore((state) => state.encounter);
  const openGmScreen = useCombatStore((state) => state.openGmScreen);

  const [copiedCode, setCopiedCode] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const settingsRef = useRef<HTMLDivElement | null>(null);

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

  // Fecha o menu da sessão ao clicar fora
  useEffect(() => {
    if (!settingsOpen) {
      return;
    }
    const onPointerDown = (e: PointerEvent) => {
      if (
        settingsRef.current &&
        !settingsRef.current.contains(e.target as Node)
      ) {
        setSettingsOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [settingsOpen]);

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

  const activeScene =
    scenes.find((s) => s.id === activeSceneId) ?? scenes[0] ?? null;
  const isGm = self?.role === "gm";

  // Deslocamento dos painéis direitos conforme o chat está aberto
  const rightInset = chatOpen ? "lg:right-[372px]" : "lg:right-4";

  return (
    <div className="relative h-screen w-full overflow-hidden bg-ink text-slate-100">
      {/* PALCO: mapa tático em tela cheia, trilho de ferramentas e popovers */}
      <TacticalMapStage />

      {/* TOPO ESQUERDO: placa da campanha */}
      <header className="frame absolute top-4 left-4 z-30 flex max-w-[min(360px,calc(100vw-32px))] items-center gap-2 py-1.5 pr-3 pl-1.5">
        <Link
          href="/"
          aria-label="Voltar ao lobby"
          title="Voltar ao lobby"
          className="tool-btn h-9 w-9 shrink-0"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
        <div className="min-w-0">
          <h1 className="truncate font-display text-[15px] font-bold text-slate-100">
            {campaign?.name ?? campaignId}
          </h1>
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span className="truncate">{activeScene?.name ?? "Sem cena"}</span>
            {encounter.active && (
              <>
                <span aria-hidden="true">·</span>
                <span className="shrink-0">Rodada {encounter.round}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={handleCopyInvite}
              title="Copiar código de convite"
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 font-bold tracking-[0.08em] text-amber-400 hover:text-amber-200"
            >
              {campaign?.inviteCode ?? "---"}
              {copiedCode ? (
                <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              ) : (
                <Copy className="h-3 w-3 opacity-70" aria-hidden="true" />
              )}
              <span className="sr-only">
                {copiedCode ? "Código copiado" : "Copiar código de convite"}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* TOPO CENTRO: ordem de iniciativa em medalhões */}
      <InitiativeRibbon />

      {/* TOPO DIREITO: presença, fichas, escudo e ajustes da sessão */}
      <div
        ref={settingsRef}
        className="frame absolute top-4 right-4 z-30 flex items-center gap-1 p-1.5"
      >
        <ul
          aria-label="Participantes online na sala"
          className="flex items-center px-1.5"
        >
          {participants.slice(0, 6).map((member, idx) => {
            const isMe = member.memberId === self?.memberId;
            return (
              <li
                key={member.memberId}
                title={`${member.displayName} (${member.role === "gm" ? "Mestre" : "Jogador"})${isMe ? " — você" : ""}`}
                className={cn(
                  "relative flex h-7 w-7 items-center justify-center rounded-full border-2 font-display text-[10px] font-bold text-slate-50",
                  idx > 0 && "-ml-1.5",
                  isMe ? "border-amber-400" : "border-emerald-500",
                )}
                style={{ backgroundColor: member.color }}
              >
                {initialsOf(member.displayName)}
                {member.role === "gm" && (
                  <Crown
                    className="absolute -top-2 left-1/2 h-3 w-3 -translate-x-1/2 text-amber-400"
                    aria-hidden="true"
                  />
                )}
              </li>
            );
          })}
          {participants.length > 6 && (
            <li className="-ml-1.5 flex h-7 w-7 items-center justify-center rounded-full border-2 border-slate-700 bg-slate-900 text-[10px] font-bold text-slate-300">
              +{participants.length - 6}
            </li>
          )}
        </ul>

        <button
          type="button"
          onClick={() => openSheet()}
          title="Fichas dos personagens"
          aria-label="Abrir fichas dos personagens"
          className="tool-btn h-10 w-10"
        >
          <BookUser className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>

        {isGm && (
          <button
            type="button"
            onClick={openGmScreen}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border border-bronze px-3 text-[13px] font-bold text-amber-400 transition-colors hover:border-gold hover:bg-[#2a231c] hover:text-amber-200"
          >
            <Crown className="h-4 w-4" aria-hidden="true" />
            <span className="hidden xl:inline">Escudo do Mestre</span>
            <span className="xl:hidden">Escudo</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setDraftName(self?.displayName ?? "");
            setSettingsOpen((prev) => !prev);
          }}
          aria-expanded={settingsOpen}
          aria-label="Ajustes da sessão"
          title="Ajustes da sessão"
          className="tool-btn h-10 w-10"
        >
          <Settings2 className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>

        {settingsOpen && self && (
          <div className="frame absolute top-full right-0 mt-2 w-72 space-y-4 p-4 text-sm">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (draftName.trim()) {
                  setSelfDisplayName(draftName);
                }
              }}
              className="space-y-1.5"
            >
              <label htmlFor="session-name" className="label-caps block">
                Seu nome na mesa
              </label>
              <div className="flex gap-1.5">
                <input
                  id="session-name"
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  maxLength={24}
                  className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="cursor-pointer rounded border border-slate-700 bg-slate-900 px-3 font-semibold text-slate-200 hover:border-amber-500"
                >
                  Salvar
                </button>
              </div>
            </form>

            <div className="space-y-1.5">
              <span className="label-caps block">Perfil desta aba</span>
              <div
                role="group"
                aria-label="Alternar perfil desta aba"
                className="grid grid-cols-2 gap-1 rounded border border-slate-800 bg-slate-950 p-1"
              >
                <button
                  type="button"
                  onClick={() => setSelfRole("gm")}
                  aria-pressed={self.role === "gm"}
                  className={cn(
                    "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded py-1.5 text-xs font-bold transition-colors",
                    self.role === "gm"
                      ? "bg-amber-900 text-amber-200 ring-1 ring-amber-500"
                      : "text-slate-400 hover:text-slate-200",
                  )}
                >
                  <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                  Mestre
                </button>
                <button
                  type="button"
                  onClick={() => setSelfRole("player")}
                  aria-pressed={self.role === "player"}
                  className={cn(
                    "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded py-1.5 text-xs font-bold transition-colors",
                    self.role === "player"
                      ? "bg-emerald-900 text-emerald-200 ring-1 ring-emerald-500"
                      : "text-slate-400 hover:text-slate-200",
                  )}
                >
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                  Jogador
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="label-caps block">Unidade de distância</span>
              <UnitToggle />
            </div>

            <p className="flex items-center gap-1.5 border-t border-slate-800 pt-3 text-xs text-slate-400">
              {runtimeMode === "supabase" ? (
                <>
                  <Database
                    className="h-3.5 w-3.5 text-emerald-400"
                    aria-hidden="true"
                  />
                  Sincronizado via Supabase ({connectionState})
                </>
              ) : (
                <>
                  <WifiOff
                    className="h-3.5 w-3.5 text-sky-400"
                    aria-hidden="true"
                  />
                  Modo demo local (multi-abas)
                </>
              )}
            </p>
          </div>
        )}
      </div>

      {/* COLUNA DIREITA (antes do chat): cartão do alvo e gerenciador de iniciativa */}
      <div
        className={cn(
          "pointer-events-none absolute top-[84px] right-4 bottom-[200px] z-20 flex w-[300px] flex-col items-end gap-2",
          rightInset,
        )}
      >
        <TargetCard />
        <InitiativeTracker />
      </div>

      {/* DIREITA: registro, chat e dados */}
      {chatOpen ? (
        <div className="absolute top-[84px] right-4 bottom-4 z-20 w-[340px] max-w-[calc(100vw-32px)]">
          <ChatRollerPanel onCollapse={() => setChatOpen(false)} />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setChatOpen(true)}
          aria-label="Abrir registro e chat"
          title="Abrir registro e chat"
          className="frame absolute top-[84px] right-4 z-20 flex h-11 w-11 cursor-pointer items-center justify-center text-slate-300 hover:text-amber-200"
        >
          <MessageSquare className="h-5 w-5" aria-hidden="true" />
        </button>
      )}

      {/* RODAPÉ: barra do personagem (estilo BG3) */}
      <div
        className={cn(
          "pointer-events-none absolute right-4 bottom-4 left-4 z-20 flex justify-center lg:left-[84px]",
          rightInset,
        )}
      >
        <PlayerActionBar />
      </div>

      {/* Drawers e Modais Sincronizados */}
      <CharacterSheetDrawer />
      <GmScreenDrawer />
      <HandoutModal />
    </div>
  );
}
