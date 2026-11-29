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
