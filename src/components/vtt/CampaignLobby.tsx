"use client";

import {
  type FormEvent,
  useEffect,
  useSyncExternalStore,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CircleUserRound,
  Crown,
  Database,
  DoorOpen,
  Loader2,
  Play,
  PlusCircle,
  Shield,
  Sparkles,
  Swords,
  WifiOff,
} from "lucide-react";
import { AccountMenuPanel, AuthPanel, MyCampaigns } from "@/components/account";
import { UnitToggle } from "@/components/vtt/UnitToggle";
import { FEET_PER_SQUARE, formatDistance } from "@/engine/units";
import {
  DEMO_CAMPAIGN,
  DEMO_CAMPAIGN_ID,
  PARTICIPANT_PALETTE,
  findCampaignByIdOrCode,
  generateInviteCode,
  loadSavedCampaigns,
  saveCampaignSummary,
  saveTabParticipant,
} from "@/lib/realtime";
import {
  createCampaignRemote,
  ensureAnonymousSession,
  getRuntimeMode,
  getTurnstileSiteKey,
  joinCampaignRemote,
  openOrCreateDemoCampaignRemote,
  type RemoteMembership,
  type RemoteResult,
} from "@/lib/supabase";
import { cn } from "@/lib/utils";
import { useAccountStore } from "@/store/useAccountStore";
import { usePreferencesStore } from "@/store/usePreferencesStore";
import type { CampaignSummary, DistanceUnit, MemberRole } from "@/types";

function slugifyCampaignName(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28);
  const suffix = Math.random().toString(36).slice(2, 6);
  return base ? `${base}-${suffix}` : `campanha-${suffix}`;
}

const SERVER_CAMPAIGNS_SNAPSHOT: CampaignSummary[] = [DEMO_CAMPAIGN];
let cachedCampaignsRaw: string | null = "__uninitialized__";
let cachedCampaignsList: CampaignSummary[] = SERVER_CAMPAIGNS_SNAPSHOT;

function subscribeCampaignsStorage(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  window.addEventListener("storage", onStoreChange);
  return () => window.removeEventListener("storage", onStoreChange);
}

function getClientCampaignsSnapshot(): CampaignSummary[] {
  if (typeof window === "undefined") {
    return SERVER_CAMPAIGNS_SNAPSHOT;
  }
  const raw = window.localStorage.getItem("tabletop-vtt:campaigns");
  if (raw !== cachedCampaignsRaw) {
    cachedCampaignsRaw = raw;
    cachedCampaignsList = loadSavedCampaigns();
    cachedCampaignsRaw = window.localStorage.getItem("tabletop-vtt:campaigns");
  }
  return cachedCampaignsList;
}

function getServerCampaignsSnapshot(): CampaignSummary[] {
  return SERVER_CAMPAIGNS_SNAPSHOT;
}

export function CampaignLobby() {
  const router = useRouter();
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);
  const setDistanceUnit = usePreferencesStore((state) => state.setDistanceUnit);
  const runtimeMode = getRuntimeMode();

  const savedCampaigns = useSyncExternalStore(
    subscribeCampaignsStorage,
    getClientCampaignsSnapshot,
    getServerCampaignsSnapshot,
  );

  // Estado: Criar Campanha
  const [newCampaignName, setNewCampaignName] = useState("");
  const [creatorName, setCreatorName] = useState("Mestre");
  const [newDefaultUnit, setNewDefaultUnit] = useState<DistanceUnit>("ft");

  // Estado: Entrar em Campanha
  const [joinCodeOrId, setJoinCodeOrId] = useState("");
  const [joinDisplayName, setJoinDisplayName] = useState("Lyra");
  const [joinRole, setJoinRole] = useState<MemberRole>("player");
  const [joinError, setJoinError] = useState<string | null>(null);

  // Modo Supabase: conta (e-mail ou anônima) antes de criar/entrar. O captcha,
  // se configurado, fica no painel de login.
  const turnstileSiteKey = runtimeMode === "supabase" ? getTurnstileSiteKey() : null;
  const accountStatus = useAccountStore((state) => state.status);
  const accountUserId = useAccountStore((state) => state.userId);
  const accountDisplayName = useAccountStore((state) => state.displayName);
  const startAccountListening = useAccountStore((state) => state.startListening);
  const [accountOpen, setAccountOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const signedIn = accountStatus === "anonymous" || accountStatus === "email";
  const isSupabase = runtimeMode === "supabase";

  useEffect(() => {
    void usePreferencesStore.persist.rehydrate();
  }, []);

  useEffect(() => {
    if (runtimeMode !== "supabase") {
      return;
    }
    return startAccountListening();
  }, [runtimeMode, startAccountListening]);

  // Nome do cadastro como padrão nos formulários de mesa
  const [appliedDisplayName, setAppliedDisplayName] = useState<string | null>(null);
  if (accountDisplayName && accountDisplayName !== appliedDisplayName) {
    setAppliedDisplayName(accountDisplayName);
    setCreatorName(accountDisplayName);
    setJoinDisplayName(accountDisplayName);
  }

  const randomPlayerColor = () =>
    PARTICIPANT_PALETTE[
      Math.floor(Math.random() * (PARTICIPANT_PALETTE.length - 1)) + 1
    ]!;

  /** Supabase: garante sessão e executa a RPC; em sucesso entra na sala. */
  const runRemote = async (
    action: () => Promise<RemoteResult<RemoteMembership>>,
    onError: (message: string) => void,
  ) => {
    setBusy(true);
    try {
      const session = await ensureAnonymousSession();
      if (!session.ok) {
        onError(session.error);
        return;
      }
      const result = await action();
      if (!result.ok) {
        onError(result.error);
        return;
      }
      saveCampaignSummary(result.data.campaign);
      router.push(`/campaign/${encodeURIComponent(result.data.campaign.id)}`);
    } finally {
      setBusy(false);
    }
  };

  const enterCampaignRoom = (
    campaignId: string,
    displayName: string,
    role: MemberRole,
  ) => {
    const color =
      role === "gm"
        ? PARTICIPANT_PALETTE[0]!
        : PARTICIPANT_PALETTE[
            Math.floor(Math.random() * (PARTICIPANT_PALETTE.length - 1)) + 1
          ]!;

    saveTabParticipant(campaignId, {
      memberId: crypto.randomUUID(),
      displayName:
        displayName.trim() || (role === "gm" ? "Mestre" : "Aventureiro"),
      role,
      color,
      lastSeenAt: Date.now(),
    });

    router.push(`/campaign/${encodeURIComponent(campaignId)}`);
  };

  const handleQuickDemo = () => {
    if (runtimeMode === "supabase") {
      // Reabre a mesa demo em que você já é Mestre, ou cria uma nova
      setLobbyError(null);
      void runRemote(
        () =>
          openOrCreateDemoCampaignRemote({
            displayName: creatorName.trim() || "Mestre",
            color: PARTICIPANT_PALETTE[0]!,
          }),
        setLobbyError,
      );
      return;
    }
    saveCampaignSummary(DEMO_CAMPAIGN);
    // Não força papel fixo caso o usuário queira abrir rápido como Mestre na aba 1
    enterCampaignRoom(DEMO_CAMPAIGN_ID, "Mestre", "gm");
  };

  const handleCreateCampaign = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = newCampaignName.trim() || "Crônicas da Fronteira";
    if (runtimeMode === "supabase") {
      setLobbyError(null);
      setDistanceUnit(newDefaultUnit);
      void runRemote(
        () =>
          createCampaignRemote({
            name: cleanName,
            defaultUnit: newDefaultUnit,
            displayName: creatorName.trim() || "Mestre",
            color: PARTICIPANT_PALETTE[0]!,
          }),
        setLobbyError,
      );
      return;
    }
    const id = slugifyCampaignName(cleanName);
    const created: CampaignSummary = {
      id,
      name: cleanName,
      inviteCode: generateInviteCode(),
      defaultUnit: newDefaultUnit,
      activeSceneId: null,
      createdAt: new Date().toISOString(),
    };

    saveCampaignSummary(created);
    setDistanceUnit(newDefaultUnit);
    enterCampaignRoom(created.id, creatorName, "gm");
  };

  const handleJoinCampaign = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const raw = joinCodeOrId.trim();
    if (!raw) {
      setJoinError("Informe o código de convite ou o ID da campanha.");
      return;
    }

    setJoinError(null);
    if (runtimeMode === "supabase") {
      // O papel vem do servidor: quem entra pelo código é Jogador
      await runRemote(
        () =>
          joinCampaignRemote({
            inviteCode: raw,
            displayName: joinDisplayName.trim() || "Aventureiro",
            color: randomPlayerColor(),
          }),
        setJoinError,
      );
      return;
    }
    const matched = findCampaignByIdOrCode(raw);
    const targetId = matched ? matched.id : raw.toLowerCase();
    enterCampaignRoom(targetId, joinDisplayName, joinRole);
  };

  return (
    <div className="min-h-screen bg-ink text-slate-100 selection:bg-amber-500/30 selection:text-amber-200">

      {/* Top Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-ink/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400 shadow-sm">
              <Swords className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-slate-100">
                  TableTop VTT
                </span>
                <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                  D&amp;D 5.5e (2024)
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Lobby de Campanhas · Discord First · Free Tier
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {runtimeMode === "supabase" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                Supabase Conectado
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-300"
                title="Operando com sincronização multi-abas via BroadcastChannel + localStorage."
              >
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Modo Demo Local
              </span>
            )}

            <UnitToggle />

            {isSupabase && signedIn && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setAccountOpen((v) => !v)}
                  aria-expanded={accountOpen}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-slate-700 px-3 py-1 text-xs font-semibold text-slate-200 hover:border-amber-500 aria-expanded:border-amber-500"
                >
                  <CircleUserRound className="h-3.5 w-3.5" aria-hidden="true" />
                  {accountStatus === "anonymous" ? "Conta anônima" : "Conta"}
                </button>
                {accountOpen && (
                  <div className="frame absolute top-full right-0 z-30 mt-2 w-72 p-4">
                    <AccountMenuPanel onSignedOut={() => setAccountOpen(false)} />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
        {/* Hero + Botão Abrir Mesa Demo Rápida */}
        <section className="flex flex-col justify-between gap-6 frame-flat p-6 sm:p-8 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-3">
            <p className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-amber-400">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Sincronização em Tempo Real · Sem Voz/Vídeo Embutido
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl">
              Reúna o grupo no Discord e comande a mesa tática em segundos.
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              Crie uma campanha, entre com código de convite ou abra uma mesa de
              demonstração instantânea. Em{" "}
              <strong className="text-sky-300">Modo Demo Local</strong>, abra
              duas abas lado a lado na mesma sala para testar presença ao vivo,
              rolagens secretas (<code className="font-mono">/gm</code>,{" "}
              <code className="font-mono">/blind</code>) e{" "}
              <strong>Heroic Inspiration</strong>.
            </p>
            <div className="flex flex-wrap gap-2 pt-1 font-mono text-xs text-slate-400">
              <span className="rounded border border-slate-800 bg-slate-900/90 px-2.5 py-1">
                1 quad. ={" "}
                <strong className="text-amber-300">
                  {formatDistance(FEET_PER_SQUARE, distanceUnit)}
                </strong>
              </span>
              <span className="rounded border border-slate-800 bg-slate-900/90 px-2.5 py-1">
                Deslocamento ={" "}
                <strong className="text-amber-300">
                  {formatDistance(30, distanceUnit)}
                </strong>
              </span>
              <span className="rounded border border-slate-800 bg-slate-900/90 px-2.5 py-1">
                Push ={" "}
                <strong className="text-emerald-300">
                  {formatDistance(10, distanceUnit)}
                </strong>
              </span>
            </div>
          </div>

          {(!isSupabase || signedIn) && (
          <div className="flex shrink-0 flex-col gap-2.5">
            <button
              type="button"
              onClick={handleQuickDemo}
              disabled={busy}
              className="inline-flex cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 items-center justify-center gap-2.5 rounded-xl bg-amber-500 px-5 py-3.5 text-sm font-extrabold text-slate-950 shadow-[0_6px_20px_rgba(0,0,0,0.5)] transition-all hover:bg-amber-400 active:scale-[0.99]"
            >
              <Play className="h-4 w-4 fill-current" aria-hidden="true" />
              Abrir Mesa Demo Rápida
            </button>
            <p className="text-center font-mono text-[11px] text-slate-400">
              {runtimeMode === "supabase" ? (
                "Reabre a sua mesa demo, se já existir"
              ) : (
                <>
                  Código: <strong className="text-slate-200">CRIPTA55</strong>
                </>
              )}
            </p>
          </div>
          )}
        </section>

        {isSupabase && accountStatus === "unknown" && (
          <p className="inline-flex items-center justify-center gap-2 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Conferindo sua sessão...
          </p>
        )}

        {isSupabase && accountStatus === "signed_out" && (
          <AuthPanel turnstileSiteKey={turnstileSiteKey} />
        )}

        {isSupabase && lobbyError && (
          <section className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5">
            <p role="alert" className="text-sm text-rose-300">
              {lobbyError}
            </p>
          </section>
        )}

        {isSupabase && signedIn && accountUserId && (
          <MyCampaigns userId={accountUserId} />
        )}

        {/* Cards: Criar Campanha & Entrar em Campanha */}
        {(!isSupabase || signedIn) && (
        <section className="grid gap-6 lg:grid-cols-2">
          {/* Criar Nova Campanha */}
          <form
            onSubmit={handleCreateCampaign}
            className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 shadow-lg"
          >
            <div className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300">
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-100">
                    Criar Nova Campanha
                  </h2>
                  <p className="text-xs text-slate-400">
                    Você entrará automaticamente com perfil de Mestre.
                  </p>
                </div>
              </div>

              <div className="space-y-3 pt-1">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">
                    Nome da Campanha
                  </span>
                  <input
                    type="text"
                    value={newCampaignName}
                    onChange={(e) => setNewCampaignName(e.target.value)}
                    placeholder="Ex.: Sombras sobre Phandalin"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-300">
                      Seu Apelido (Mestre)
                    </span>
                    <input
                      type="text"
                      value={creatorName}
                      onChange={(e) => setCreatorName(e.target.value)}
                      placeholder="Mestre"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-300">
                      Unidade Padrão
                    </span>
                    <select
                      value={newDefaultUnit}
                      onChange={(e) =>
                        setNewDefaultUnit(e.target.value as DistanceUnit)
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-amber-400 focus:outline-none"
                    >
                      <option value="ft">Pés (5 ft / quadrado)</option>
                      <option value="m">Metros (1,5 m / quadrado)</option>
                    </select>
                  </label>
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="mt-6 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-amber-500/40 disabled:cursor-not-allowed disabled:opacity-60 bg-amber-500/15 px-4 py-2.5 text-sm font-bold text-amber-200 transition-colors hover:bg-amber-500/25"
            >
              <Crown className="h-4 w-4" aria-hidden="true" />
              Criar Sala como Mestre
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          {/* Entrar em Campanha Existente */}
          <form
            onSubmit={handleJoinCampaign}
            className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6 shadow-lg"
          >
            <div className="space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                  <DoorOpen className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-100">
                    Entrar em Campanha Existente
                  </h2>
                  <p className="text-xs text-slate-400">
                    {runtimeMode === "supabase" ? (
                      "Use o código de convite que o Mestre compartilhou. Você entra como Jogador."
                    ) : (
                      <>
                        Use o código de convite (ex.:{" "}
                        <code className="font-mono text-slate-200">CRIPTA55</code>)
                        ou o ID da sala.
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="space-y-3 pt-1">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-300">
                    {runtimeMode === "supabase"
                      ? "Código de Convite"
                      : "Código de Convite ou ID da Campanha"}
                  </span>
                  <input
                    type="text"
                    value={joinCodeOrId}
                    onChange={(e) => {
                      setJoinCodeOrId(e.target.value);
                      if (joinError) {
                        setJoinError(null);
                      }
                    }}
                    placeholder={
                      runtimeMode === "supabase"
                        ? "Ex.: K7QX2MZP"
                        : "Ex.: CRIPTA55 ou mesa-demo-55e"
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm text-slate-100 placeholder:font-sans placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                  />
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-slate-300">
                      Seu Apelido na Mesa
                    </span>
                    <input
                      type="text"
                      value={joinDisplayName}
                      onChange={(e) => setJoinDisplayName(e.target.value)}
                      placeholder="Ex.: Lyra"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
                    />
                  </label>

                  {runtimeMode !== "supabase" && (
                    <div className="space-y-1">
                      <span className="block text-xs font-medium text-slate-300">
                        Papel na Sessão (teste local)
                      </span>
                      <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-slate-700 bg-slate-950 p-1">
                        <button
                          type="button"
                          onClick={() => setJoinRole("player")}
                          className={cn(
                            "cursor-pointer rounded-md py-1 text-xs font-semibold transition-colors",
                            joinRole === "player"
                              ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                              : "text-slate-400 hover:text-slate-200",
                          )}
                        >
                          Jogador
                        </button>
                        <button
                          type="button"
                          onClick={() => setJoinRole("gm")}
                          className={cn(
                            "cursor-pointer rounded-md py-1 text-xs font-semibold transition-colors",
                            joinRole === "gm"
                              ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                              : "text-slate-400 hover:text-slate-200",
                          )}
                        >
                          Mestre
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {joinError && (
                  <p role="alert" className="text-xs text-rose-300">
                    {joinError}
                  </p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="mt-6 inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-500/40 disabled:cursor-not-allowed disabled:opacity-60 bg-emerald-500/15 px-4 py-2.5 text-sm font-bold text-emerald-200 transition-colors hover:bg-emerald-500/25"
            >
              <Shield className="h-4 w-4" aria-hidden="true" />
              Entrar na Mesa
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </section>

        )}

        {/* Lista rápida de Campanhas Salvas (modo demo; no Supabase: "Minhas mesas") */}
        {!isSupabase && (
        <section className="rounded-2xl border border-slate-800/80 bg-slate-900/40 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Mesas Disponíveis neste Navegador
            </h2>
            <span className="text-xs text-slate-500">
              Entrada rápida em 1 clique
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {savedCampaigns.map((camp) => (
              <div
                key={camp.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3"
              >
                <div>
                  <p className="text-sm font-semibold text-slate-100">
                    {camp.name}
                  </p>
                  <p className="font-mono text-xs text-slate-400">
                    Convite:{" "}
                    <strong className="text-amber-300">
                      {camp.inviteCode}
                    </strong>{" "}
                    · ID: {camp.id}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => enterCampaignRoom(camp.id, "Mestre", "gm")}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-300 transition-colors hover:bg-amber-500/20"
                    >
                      <Crown className="h-3 w-3" aria-hidden="true" />
                      Mestre
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        enterCampaignRoom(camp.id, "Aventureiro", "player")
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20"
                    >
                      <Shield className="h-3 w-3" aria-hidden="true" />
                      Jogador
                    </button>

                </div>
              </div>
            ))}
          </div>
        </section>
        )}
      </main>
    </div>
  );
}
