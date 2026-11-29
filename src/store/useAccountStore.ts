import { create } from "zustand";
import { clearLocalMediaCache } from "@/lib/media";
import { clearLocalCampaignCache } from "@/lib/realtime";
import {
  changePassword as changePasswordRemote,
  createEmailAccount,
  ensureAnonymousSession,
  getAccountInfo,
  getRuntimeMode,
  getSupabaseBrowserClient,
  signInWithEmail,
  signOutAccount,
  type AccountActionResult,
} from "@/lib/supabase";
import { useCharacterStore } from "./useCharacterStore";
import { useCombatStore } from "./useCombatStore";
import { disconnectActiveRoom, useRoomStore } from "./useRoomStore";
import { useSceneStore } from "./useSceneStore";

/**
 * Conta do usuário no modo Supabase.
 * - `unknown`: ainda lendo a sessão;
 * - `signed_out`: sem sessão;
 * - `anonymous`: sessão anônima (acesso preso a este navegador);
 * - `email`: conta com e-mail e senha;
 * - `demo`: modo local sem Supabase (sem contas).
 *
 * O e-mail fica só aqui, em memória, para o próprio usuário: nunca vai para
 * localStorage, tabelas ou broadcast.
 */
export type AccountStatus = "unknown" | "signed_out" | "anonymous" | "email" | "demo";

export interface AccountState {
  status: AccountStatus;
  email: string | null;
  userId: string | null;
  /** Nome sugerido para os formulários de mesa (do cadastro). */
  displayName: string | null;
  refresh: () => Promise<void>;
  /** Acompanha login/logout/renovação (inclusive em outras abas). */
  startListening: () => () => void;
  signIn: (email: string, password: string, captchaToken?: string) => Promise<AccountActionResult>;
  /** Numa sessão anônima, converte a própria sessão (mesmo user_id). */
  createAccount: (
    email: string,
    password: string,
    options?: { captchaToken?: string; displayName?: string },
  ) => Promise<AccountActionResult>;
  continueAnonymously: (captchaToken?: string) => Promise<AccountActionResult>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AccountActionResult>;
  /** Sai da conta e apaga deste navegador todo o cache de campanha. */
  signOut: () => Promise<void>;
}

/** Zera as stores da mesa (o estado inicial de cada uma, sem dados). */
export function resetCampaignStores(): void {
  disconnectActiveRoom();
  useRoomStore.setState(useRoomStore.getInitialState(), true);
  useCharacterStore.setState(useCharacterStore.getInitialState(), true);
  useSceneStore.setState(useSceneStore.getInitialState(), true);
  useCombatStore.setState(useCombatStore.getInitialState(), true);
}

export const useAccountStore = create<AccountState>((set, get) => ({
  status: getRuntimeMode() === "supabase" ? "unknown" : "demo",
  email: null,
  userId: null,
  displayName: null,

  refresh: async () => {
    if (getRuntimeMode() !== "supabase") {
      set({ status: "demo", email: null, userId: null, displayName: null });
      return;
    }
    const info = await getAccountInfo();
    if (!info) {
      set({ status: "signed_out", email: null, userId: null, displayName: null });
      return;
    }
    set({
      status: info.isAnonymous ? "anonymous" : "email",
      email: info.isAnonymous ? null : info.email,
      userId: info.userId,
      displayName: info.displayName,
    });
  },

  startListening: () => {
    const supabase = getSupabaseBrowserClient();
    void get().refresh();
    if (!supabase) {
      return () => {};
    }
    const { data } = supabase.auth.onAuthStateChange(() => {
      // Fora do callback do Auth (evita chamar o Auth dentro dele)
      setTimeout(() => void get().refresh(), 0);
    });
    return () => data.subscription.unsubscribe();
  },

  signIn: async (email, password, captchaToken) => {
    const previousUserId = get().userId;
    const result = await signInWithEmail(email, password, captchaToken);
    if (result.ok) {
      await get().refresh();
      if (previousUserId && previousUserId !== get().userId) {
        // Trocou de usuário (ex.: deixou uma sessão anônima para trás)
        clearLocalCampaignCache();
        resetCampaignStores();
      }
    }
    return result;
  },

  createAccount: async (email, password, options) => {
    const result = await createEmailAccount(email, password, options);
    if (result.ok) {
      await get().refresh();
    }
    return result;
  },

  continueAnonymously: async (captchaToken) => {
    const session = await ensureAnonymousSession(captchaToken);
    if (!session.ok) {
      return { ok: false, error: session.error, code: "auth" };
    }
    await get().refresh();
    return { ok: true };
  },

  changePassword: (currentPassword, newPassword) =>
    changePasswordRemote(currentPassword, newPassword),

  signOut: async () => {
    resetCampaignStores();
    await signOutAccount();
    clearLocalCampaignCache();
    await clearLocalMediaCache();
    set({
      status: getRuntimeMode() === "supabase" ? "signed_out" : "demo",
      email: null,
      userId: null,
      displayName: null,
    });
  },
}));
