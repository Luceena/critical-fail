import {
  AUTH_MESSAGES,
  isEmailTakenError,
  mapAuthError,
  validateEmail,
  validatePassword,
  type AuthErrorLike,
} from "@/lib/auth/accountRules";
import { getSupabaseBrowserClient, syncRealtimeAuth } from "./client";

/**
 * Identidade anônima do Supabase Auth (Anonymous Sign-in).
 *
 * A sessão fica persistida pelo supabase-js no `localStorage` deste navegador:
 * trocar de navegador ou limpar os dados do site cria um novo usuário (e perde
 * o vínculo de Mestre). Ver "Limitações conhecidas" no PR.
 */

export type AnonymousSessionResult =
  | { ok: true; userId: string }
  | { ok: false; error: string; needsCaptcha: boolean };

/** Site key pública do Cloudflare Turnstile, quando o captcha está ativo no projeto. */
export function getTurnstileSiteKey(): string | null {
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  return key ? key : null;
}

/** Retorna o id do usuário já autenticado neste navegador, sem criar sessão. */
export async function getCurrentUserId(): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return null;
  }
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

/**
 * Garante uma sessão (reaproveita a existente ou faz `signInAnonymously`).
 * Com captcha ativo no painel, o primeiro login exige `captchaToken`.
 */
export async function ensureAnonymousSession(
  captchaToken?: string,
): Promise<AnonymousSessionResult> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return {
      ok: false,
      error: "Supabase não configurado.",
      needsCaptcha: false,
    };
  }

  const existing = await getCurrentUserId();
  if (existing) {
    await syncRealtimeAuth();
    return { ok: true, userId: existing };
  }

  if (!captchaToken && getTurnstileSiteKey()) {
    return {
      ok: false,
      error: "Confirme que você é humano para entrar.",
      needsCaptcha: true,
    };
  }

  const { data, error } = await supabase.auth.signInAnonymously(
    captchaToken ? { options: { captchaToken } } : undefined,
  );
  if (error || !data.user) {
    const message = error?.message ?? "";
    const captchaProblem = /captcha/i.test(message);
    return {
      ok: false,
      error: captchaProblem
        ? "Verificação de captcha falhou. Tente novamente."
        : "Não foi possível iniciar a sessão anônima. Verifique se o Anonymous Sign-in está ativo no Supabase.",
      needsCaptcha: captchaProblem,
    };
  }
  await syncRealtimeAuth();
  return { ok: true, userId: data.user.id };
}

// ---------------------------------------------------------------------------
// Contas com e-mail e senha
// ---------------------------------------------------------------------------
// Sem confirmação de e-mail e sem "esqueci a senha" por e-mail por enquanto
// (o e-mail embutido do Supabase só envia para a equipe do projeto).
// O e-mail da conta só sai daqui para o próprio usuário: nunca é gravado em
// tabelas que outros membros leiam.

export interface AccountInfo {
  userId: string;
  /** E-mail da conta; `null` em sessão anônima. Só para o próprio usuário. */
  email: string | null;
  isAnonymous: boolean;
  /**
   * Nome de exibição sugerido (user_metadata, visível só ao próprio usuário).
   * O nome em cada mesa continua sendo o `display_name` da campanha.
   */
  displayName: string | null;
}

function metadataFor(displayName?: string): { display_name: string } | undefined {
  const clean = displayName?.trim().slice(0, 28);
  return clean ? { display_name: clean } : undefined;
}

export type AccountActionResult =
  | { ok: true }
  | {
      ok: false;
      error: string;
      /** `email_taken`: o e-mail já pertence a outra conta. */
      code: "email_taken" | "validation" | "auth" | "offline";
    };

const OFFLINE_ACCOUNT: AccountActionResult = {
  ok: false,
  error: "Supabase não configurado.",
  code: "offline",
};

function fail(error: AuthErrorLike): AccountActionResult {
  return {
    ok: false,
    error: mapAuthError(error),
    code: isEmailTakenError(error) ? "email_taken" : "auth",
  };
}

function invalid(message: string): AccountActionResult {
  return { ok: false, error: message, code: "validation" };
}

function credentialsProblem(email: string, password: string): string | null {
  return validateEmail(email) ?? validatePassword(password);
}

/** Conta da sessão atual (lida da sessão local, sem ida ao servidor). */
export async function getAccountInfo(): Promise<AccountInfo | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return null;
  }
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) {
    return null;
  }
  return {
    userId: user.id,
    email: user.email ? user.email : null,
    isAnonymous: Boolean(user.is_anonymous),
    displayName:
      typeof user.user_metadata?.display_name === "string"
        ? user.user_metadata.display_name
        : null,
  };
}

export async function signInWithEmail(
  email: string,
  password: string,
  captchaToken?: string,
): Promise<AccountActionResult> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return OFFLINE_ACCOUNT;
  }
  const emailProblem = validateEmail(email);
  if (emailProblem) {
    return invalid(emailProblem);
  }
  if (password.length === 0) {
    return invalid(AUTH_MESSAGES.invalidCredentials);
  }
  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
      ...(captchaToken ? { options: { captchaToken } } : {}),
    });
    if (error) {
      return fail(error);
    }
    await syncRealtimeAuth();
    return { ok: true };
  } catch {
    return invalid(AUTH_MESSAGES.network);
  }
}

/**
 * Sessão anônima → conta com e-mail, na PRÓPRIA sessão (`updateUser`): mantém
 * o mesmo `user_id`, as campanhas, o papel e as fichas. Se o e-mail já
 * pertence a outra conta, devolve `email_taken` (nada é mesclado).
 */
export async function convertAnonymousAccount(
  email: string,
  password: string,
  displayName?: string,
): Promise<AccountActionResult> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return OFFLINE_ACCOUNT;
  }
  const problem = credentialsProblem(email, password);
  if (problem) {
    return invalid(problem);
  }
  try {
    const data = metadataFor(displayName);
    const { error } = await supabase.auth.updateUser({
      email: email.trim(),
      password,
      ...(data ? { data } : {}),
    });
    if (error) {
      return fail(error);
    }
    return { ok: true };
  } catch {
    return invalid(AUTH_MESSAGES.network);
  }
}

/**
 * "Criar conta": numa sessão anônima, converte a própria sessão; sem sessão,
 * cadastra com `signUp` (Confirm email desligado: já entra).
 */
export async function createEmailAccount(
  email: string,
  password: string,
  options: { captchaToken?: string; displayName?: string } = {},
): Promise<AccountActionResult> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return OFFLINE_ACCOUNT;
  }
  const problem = credentialsProblem(email, password);
  if (problem) {
    return invalid(problem);
  }
  const current = await getAccountInfo();
  if (current?.isAnonymous) {
    return convertAnonymousAccount(email, password, options.displayName);
  }
  try {
    const metadata = metadataFor(options.displayName);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        ...(options.captchaToken ? { captchaToken: options.captchaToken } : {}),
        ...(metadata ? { data: metadata } : {}),
      },
    });
    if (error) {
      return fail(error);
    }
    if (!data.session) {
      // Painel com "Confirm email" ligado: sem serviço de e-mail, não há como confirmar.
      return invalid(
        "A conta foi criada, mas o servidor exige confirmação por e-mail, que ainda não está configurada. Fale com o administrador.",
      );
    }
    await syncRealtimeAuth();
    return { ok: true };
  } catch {
    return invalid(AUTH_MESSAGES.network);
  }
}

/**
 * Troca de senha: confirma a senha atual com `signInWithPassword` e só então
 * chama `updateUser({ password })`. Sem serviço de e-mail não existe código
 * de reautenticação ("Secure password change" deve ficar desligado).
 */
export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<AccountActionResult> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return OFFLINE_ACCOUNT;
  }
  const passwordProblem = validatePassword(newPassword);
  if (passwordProblem) {
    return invalid(passwordProblem);
  }
  if (newPassword === currentPassword) {
    return invalid(AUTH_MESSAGES.samePassword);
  }
  const account = await getAccountInfo();
  if (!account?.email || account.isAnonymous) {
    return invalid("Crie uma conta com e-mail antes de definir uma senha.");
  }
  try {
    const check = await supabase.auth.signInWithPassword({
      email: account.email,
      password: currentPassword,
    });
    if (check.error) {
      return check.error.code === "invalid_credentials"
        ? invalid(AUTH_MESSAGES.wrongCurrentPassword)
        : fail(check.error);
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      return fail(error);
    }
    return { ok: true };
  } catch {
    return invalid(AUTH_MESSAGES.network);
  }
}

/** Encerra a sessão só neste navegador (outros aparelhos continuam). */
export async function signOutAccount(): Promise<void> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }
  try {
    await supabase.auth.signOut({ scope: "local" });
  } catch {
    // Mesmo sem rede, a sessão local é descartada pelo supabase-js.
  }
}
