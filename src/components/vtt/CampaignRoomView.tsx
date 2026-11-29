"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookUser,
  Check,
  Copy,
  Crown,
  Database,
  FlaskConical,
  Loader2,
  LogOut,
  MessageSquare,
  RefreshCw,
  Settings2,
  Shield,
  UserMinus,
  WifiOff,
  X,
} from "lucide-react";
import { AccountMenuPanel } from "@/components/account";
import { ChatRollerPanel } from "@/components/chat";
import {
  GmScreenDrawer,
  HandoutModal,
  InitiativeRibbon,
  InitiativeTracker,
  PlayerActionBar,
} from "@/components/combat";
import { CharacterOwnerSelect, CharacterSheetDrawer } from "@/components/sheet";
import { TacticalMapStage } from "@/components/vtt/TacticalMapStage";
import { TargetCard } from "@/components/vtt/TargetCard";
import { UnitToggle } from "@/components/vtt/UnitToggle";
import { cn } from "@/lib/utils";
import {
  useAccountStore,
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
  const router = useRouter();
  const startAccountListening = useAccountStore((state) => state.startListening);
  const campaign = useRoomStore((state) => state.campaign);
  const self = useRoomStore((state) => state.self);
  const participants = useRoomStore((state) => state.participants);
  const runtimeMode = useRoomStore((state) => state.runtimeMode);
  const connectionState = useRoomStore((state) => state.connectionState);
  const joinRoom = useRoomStore((state) => state.joinRoom);
  const setDemoRole = useRoomStore((state) => state.setDemoRole);
  const membershipStatus = useRoomStore((state) => state.membershipStatus);
  const membershipError = useRoomStore((state) => state.membershipError);
  const setSelfDisplayName = useRoomStore((state) => state.setSelfDisplayName);
  const refreshMembers = useRoomStore((state) => state.refreshMembers);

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

  useEffect(() => {
    if (runtimeMode !== "supabase") {
      return;
    }
    return startAccountListening();
  }, [runtimeMode, startAccountListening]);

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

  if (membershipStatus === "pending") {
    return (
      <div className="flex min-h-screen items-center justify-center gap-2 bg-ink text-sm text-slate-400">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Conferindo seu acesso à mesa...
      </div>
    );
  }

  if (membershipStatus === "not_member" || membershipStatus === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ink p-6 text-slate-100">
        <div className="frame max-w-md space-y-4 p-6 text-center">
          <h1 className="font-display text-lg font-bold">
            {membershipStatus === "error"
              ? "Não foi possível abrir a mesa"
              : "Você não faz parte desta mesa"}
          </h1>
          <p className="text-sm text-slate-300">
            {membershipError ??
              "Peça o código de convite ao Mestre e entre pela tela inicial."}
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-bronze px-3 py-2 text-sm font-bold text-amber-300 hover:border-gold"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Voltar ao lobby
          </Link>
        </div>
      </div>
    );
  }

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

      {runtimeMode === "local-demo" && (
        <p
          role="note"
          className="absolute top-[68px] left-4 z-30 inline-flex items-center gap-1.5 rounded border border-sky-500/40 bg-sky-950/90 px-2.5 py-1 text-xs font-semibold text-sky-200"
          title="Sem Supabase configurado, o papel é escolhido em cada aba para testar Mestre e Jogador lado a lado."
        >
          <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
          Modo de teste local: papéis não são verificados
        </p>
      )}

      <RoomNotices />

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
            if (!settingsOpen && isGm) {
              // Garantia: o Mestre vê quem entrou/mudou de papel ao abrir
              void refreshMembers();
            }
            setSettingsOpen((prev) => !prev);
          }}
          aria-expanded={settingsOpen}
          title="Ajustes da mesa: seu nome, papel, membros e fichas"
          className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-md border border-slate-700 px-3 text-[13px] font-bold text-slate-200 transition-colors hover:border-amber-500 hover:text-amber-200 aria-expanded:border-amber-500 aria-expanded:text-amber-200"
        >
          <Settings2 className="h-4 w-4" aria-hidden="true" />
          Mesa
        </button>

        {settingsOpen && self && (
          <div className="frame absolute top-full right-0 mt-2 max-h-[calc(100vh-96px)] w-72 space-y-4 overflow-y-auto p-4 text-sm">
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

            {runtimeMode === "supabase" ? (
              <RoomMembersPanel onLeft={() => router.push("/")} />
            ) : (
              <div className="space-y-1.5">
                <span className="label-caps block">
                  Perfil desta aba (modo de teste)
                </span>
                <div
                  role="group"
                  aria-label="Alternar perfil desta aba"
                  className="grid grid-cols-2 gap-1 rounded border border-slate-800 bg-slate-950 p-1"
                >
                  <button
                    type="button"
                    onClick={() => setDemoRole("gm")}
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
                    onClick={() => setDemoRole("player")}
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
                <p className="text-xs text-slate-500">
                  Sem Supabase, qualquer aba pode ser Mestre. Útil para testar com
                  duas abas.
                </p>
              </div>
            )}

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
                  Modo de teste local (multi-abas, sem verificação)
                </>
              )}
            </p>

            {runtimeMode === "supabase" && (
              <div className="border-t border-slate-800 pt-3">
                <AccountMenuPanel onSignedOut={() => router.push("/")} />
              </div>
            )}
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

const NOTICE_TTL_MS = 4500;

/** Avisos locais (ex.: "Ação restrita ao Mestre."), somem sozinhos. */
function RoomNotices() {
  const notices = useRoomStore((state) => state.notices);
  const dismissNotice = useRoomStore((state) => state.dismissNotice);

  useEffect(() => {
    if (notices.length === 0) {
      return;
    }
    const oldest = notices[0]!;
    const wait = Math.max(0, oldest.createdAt + NOTICE_TTL_MS - Date.now());
    const timer = setTimeout(() => dismissNotice(oldest.id), wait);
    return () => clearTimeout(timer);
  }, [notices, dismissNotice]);

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute top-[92px] left-1/2 z-40 flex -translate-x-1/2 flex-col items-center gap-1.5"
    >
      {notices.map((notice) => (
        <div
          key={notice.id}
          className="frame pointer-events-auto flex items-center gap-2 px-3 py-2 text-sm text-amber-100"
        >
          <Shield className="h-4 w-4 text-amber-400" aria-hidden="true" />
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => dismissNotice(notice.id)}
            aria-label="Fechar aviso"
            className="cursor-pointer text-slate-400 hover:text-slate-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

/**
 * Supabase: papel vindo de campaign_members. O Mestre promove/rebaixa, remove
 * membros e troca o código de convite; qualquer membro pode sair da mesa.
 */
function RoomMembersPanel({ onLeft }: { onLeft: () => void }) {
  const self = useRoomStore((state) => state.self);
  const campaign = useRoomStore((state) => state.campaign);
  const members = useRoomStore((state) => state.members);
  const setMemberRole = useRoomStore((state) => state.setMemberRole);
  const removeMember = useRoomStore((state) => state.removeMember);
  const leaveCampaign = useRoomStore((state) => state.leaveCampaign);
  const regenerateInviteCode = useRoomStore((state) => state.regenerateInviteCode);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [removedName, setRemovedName] = useState<string | null>(null);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [busy, setBusy] = useState(false);
  const isGm = self?.role === "gm";
  const gmCount = members.filter((m) => m.role === "gm").length;
  const selfIsLastGm = isGm && gmCount <= 1;

  const change = async (memberId: string, role: "gm" | "player") => {
    setPendingId(memberId);
    try {
      await setMemberRole(memberId, role);
    } finally {
      setPendingId(null);
    }
  };

  const remove = async (memberId: string, name: string) => {
    setPendingId(memberId);
    try {
      if (await removeMember(memberId)) {
        setRemovedName(name);
      }
    } finally {
      setPendingId(null);
      setConfirmRemoveId(null);
    }
  };

  const regenerate = async () => {
    setBusy(true);
    try {
      if (await regenerateInviteCode()) {
        setRemovedName(null);
      }
    } finally {
      setBusy(false);
      setConfirmRegenerate(false);
    }
  };

  const leave = async () => {
    setBusy(true);
    const ok = await leaveCampaign();
    setBusy(false);
    setConfirmLeave(false);
    if (ok) {
      onLeft();
    }
  };

  return (
    <div className="space-y-2">
      <span className="label-caps block">Seu papel nesta mesa</span>
      <p
        className={cn(
          "inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-bold",
          isGm
            ? "bg-amber-900 text-amber-200 ring-1 ring-amber-500"
            : "bg-emerald-900 text-emerald-200 ring-1 ring-emerald-500",
        )}
      >
        {isGm ? (
          <Crown className="h-3.5 w-3.5" aria-hidden="true" />
        ) : (
          <Shield className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {isGm ? "Mestre" : "Jogador"}
      </p>

      {isGm && campaign && (
        <div className="space-y-1.5 rounded border border-slate-800 bg-slate-950 p-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400">
              Código de convite:{" "}
              <strong className="tracking-[0.08em] text-amber-300">
                {campaign.inviteCode}
              </strong>
            </span>
            {!confirmRegenerate && (
              <button
                type="button"
                onClick={() => setConfirmRegenerate(true)}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded border border-slate-700 px-1.5 py-0.5 font-semibold text-slate-300 hover:border-amber-500"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Gerar novo código
              </button>
            )}
          </div>
          {confirmRegenerate && (
            <div className="space-y-1.5">
              <p className="text-amber-300">
                O código atual deixa de funcionar: quem ainda não entrou vai precisar
                do código novo.
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmRegenerate(false)}
                  className="cursor-pointer rounded border border-slate-700 py-1 font-semibold text-slate-300 hover:border-slate-500"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void regenerate()}
                  className="cursor-pointer rounded bg-amber-500 py-1 font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  Gerar código
                </button>
              </div>
            </div>
          )}
          {removedName && !confirmRegenerate && (
            <p role="status" className="text-slate-400">
              {removedName} saiu da mesa. Gere um novo código para que não volte
              com o código atual.
            </p>
          )}
        </div>
      )}

      {members.length > 0 && (
        <ul aria-label="Membros da mesa" className="max-h-56 space-y-1 overflow-y-auto">
          {members.map((member) => {
            const isMe = member.id === self?.memberId;
            const memberIsGm = member.role === "gm";
            const isLastGm = memberIsGm && gmCount <= 1;
            const confirming = confirmRemoveId === member.id;
            return (
              <li
                key={member.id}
                className="space-y-1 rounded border border-slate-800 bg-slate-950 px-2 py-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: member.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-slate-200">
                      {member.displayName}
                      {isMe ? " (você)" : ""}
                    </span>
                    {memberIsGm && (
                      <Crown className="h-3 w-3 shrink-0 text-amber-400" aria-label="Mestre" />
                    )}
                  </span>
                  {isGm && !isLastGm && !confirming && (
                    <span className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        disabled={pendingId === member.id}
                        onClick={() =>
                          void change(member.id, memberIsGm ? "player" : "gm")
                        }
                        className="cursor-pointer rounded border border-slate-700 px-1.5 py-0.5 font-semibold text-slate-300 hover:border-amber-500 disabled:opacity-50"
                      >
                        {memberIsGm ? "Rebaixar" : "Promover"}
                      </button>
                      {!isMe && (
                        <button
                          type="button"
                          aria-label={`Remover ${member.displayName} da mesa`}
                          title="Remover da mesa"
                          disabled={pendingId === member.id}
                          onClick={() => setConfirmRemoveId(member.id)}
                          className="cursor-pointer rounded border border-slate-700 px-1 py-0.5 text-rose-300 hover:border-rose-500 disabled:opacity-50"
                        >
                          <UserMinus className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  )}
                </div>
                {confirming && (
                  <div className="space-y-1">
                    <p className="text-rose-200">
                      Remover {member.displayName} da mesa? As fichas dele ficam sem
                      dono.
                    </p>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(null)}
                        className="cursor-pointer rounded border border-slate-700 py-0.5 font-semibold text-slate-300"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={pendingId === member.id}
                        onClick={() => void remove(member.id, member.displayName)}
                        className="cursor-pointer rounded bg-rose-600 py-0.5 font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                      >
                        Remover da mesa
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!isGm && (
        <p className="text-xs text-slate-500">
          Só o Mestre pode promover alguém a Mestre.
        </p>
      )}
      {isGm && <CharacterOwnersList />}

      <div className="space-y-1.5 border-t border-slate-800 pt-2">
        {confirmLeave ? (
          <>
            <p className="text-xs text-rose-200">
              Sair desta mesa? Suas fichas ficam sem dono e você precisará de um
              código de convite para voltar.
            </p>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setConfirmLeave(false)}
                className="cursor-pointer rounded border border-slate-700 py-1 font-semibold text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void leave()}
                className="cursor-pointer rounded bg-rose-600 py-1 font-bold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                Sair da mesa
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={selfIsLastGm}
              onClick={() => setConfirmLeave(true)}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded border border-slate-700 py-1 text-xs font-semibold text-slate-300 hover:border-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sair da mesa
            </button>
            {selfIsLastGm && (
              <p className="text-xs text-slate-500">
                Você é o único Mestre: promova outro membro antes de sair.
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Mestre: entrega cada ficha a um membro da mesa (ou deixa sem dono). */
function CharacterOwnersList() {
  const characters = useCharacterStore((state) => state.characters);
  if (characters.length === 0) {
    return null;
  }
  return (
    <div className="space-y-1.5 border-t border-slate-800 pt-2">
      <span className="label-caps block">Fichas da mesa</span>
      <ul aria-label="Dono de cada ficha" className="max-h-48 space-y-1 overflow-y-auto">
        {characters.map((character) => (
          <li
            key={character.id}
            className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950 px-2 py-1.5 text-xs"
          >
            <span className="min-w-0 truncate text-slate-200">
              {character.sheet.name}
            </span>
            <CharacterOwnerSelect characterId={character.id} />
          </li>
        ))}
      </ul>
    </div>
  );
}
