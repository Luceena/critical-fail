"use client";

import { type FormEvent, useState } from "react";
import { KeyRound, LogIn, UserPlus, UserRound } from "lucide-react";
import { TurnstileWidget } from "@/components/vtt/TurnstileWidget";
import {
  MIN_PASSWORD_LENGTH,
  validateEmail,
  validatePassword,
} from "@/lib/auth/accountRules";
import { cn } from "@/lib/utils";
import { useAccountStore } from "@/store/useAccountStore";

type AuthTab = "signin" | "signup";

export const FORGOT_PASSWORD_TEXT =
  "Ainda não enviamos e-mails de recuperação. Fale com o administrador da mesa para redefinir sua senha.";

export const ANONYMOUS_WARNING =
  "Sem conta, seu acesso fica preso a este navegador: se limpar os dados do site ou trocar de aparelho, você perde as mesas.";

const inputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none";

/** Lobby sem sessão (modo Supabase): Entrar, Criar conta ou continuar sem conta. */
export function AuthPanel({ turnstileSiteKey }: { turnstileSiteKey: string | null }) {
  const signIn = useAccountStore((s) => s.signIn);
  const createAccount = useAccountStore((s) => s.createAccount);
  const continueAnonymously = useAccountStore((s) => s.continueAnonymously);

  const [tab, setTab] = useState<AuthTab>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);

  const captchaMissing = Boolean(turnstileSiteKey) && !captchaToken;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem =
      validateEmail(email) ?? (tab === "signup" ? validatePassword(password) : null);
    if (problem) {
      setError(problem);
      return;
    }
    if (tab === "signup" && !displayName.trim()) {
      setError("Informe um nome de exibição.");
      return;
    }
    setBusy(true);
    setError(null);
    const captcha = captchaToken ?? undefined;
    const result =
      tab === "signin"
        ? await signIn(email, password, captcha)
        : await createAccount(email, password, {
            ...(captcha ? { captchaToken: captcha } : {}),
            displayName,
          });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
    }
  };

  const goAnonymous = async () => {
    setBusy(true);
    setError(null);
    const result = await continueAnonymously(captchaToken ?? undefined);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
    }
  };

  return (
    <section
      aria-labelledby="auth-title"
      className="mx-auto w-full max-w-md space-y-4 rounded-2xl border border-slate-800/90 bg-slate-900/60 p-6"
    >
      <h2 id="auth-title" className="text-base font-bold text-slate-100">
        Entre para ver suas mesas
      </h2>

      <div
        role="tablist"
        aria-label="Entrar ou criar conta"
        className="grid grid-cols-2 gap-1 rounded-lg border border-slate-800 bg-slate-950 p-1"
      >
        {(
          [
            ["signin", "Entrar", LogIn],
            ["signup", "Criar conta", UserPlus],
          ] as const
        ).map(([value, label, Icon]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            onClick={() => {
              setTab(value);
              setError(null);
            }}
            className={cn(
              "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md py-2 text-sm font-bold transition-colors",
              tab === value
                ? "bg-amber-500 text-slate-950"
                : "text-slate-300 hover:text-amber-200",
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      <form onSubmit={(e) => void submit(e)} className="space-y-3" noValidate>
        <div className="space-y-1">
          <label htmlFor="auth-email" className="text-xs font-semibold text-slate-300">
            E-mail
          </label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputClass}
            placeholder="nome@exemplo.com"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="auth-password" className="text-xs font-semibold text-slate-300">
            Senha
          </label>
          <input
            id="auth-password"
            type="password"
            autoComplete={tab === "signin" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
          {tab === "signup" && (
            <p className="text-xs text-slate-500">
              Mínimo de {MIN_PASSWORD_LENGTH} caracteres.
            </p>
          )}
        </div>
        {tab === "signup" && (
          <div className="space-y-1">
            <label htmlFor="auth-name" className="text-xs font-semibold text-slate-300">
              Nome de exibição
            </label>
            <input
              id="auth-name"
              type="text"
              maxLength={28}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={inputClass}
              placeholder="Como a mesa vai te chamar"
            />
            <p className="text-xs text-slate-500">
              Você pode usar um nome diferente em cada mesa. O e-mail nunca aparece
              para os outros.
            </p>
          </div>
        )}

        {turnstileSiteKey && (
          <TurnstileWidget siteKey={turnstileSiteKey} onToken={setCaptchaToken} />
        )}

        {error && (
          <p role="alert" className="text-sm text-rose-300">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || captchaMissing}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {tab === "signin" ? "Entrar" : "Criar conta"}
        </button>
      </form>

      {tab === "signin" && (
        <div className="text-xs">
          <button
            type="button"
            onClick={() => setShowForgot((v) => !v)}
            aria-expanded={showForgot}
            className="inline-flex cursor-pointer items-center gap-1 text-slate-400 underline-offset-2 hover:text-amber-200 hover:underline"
          >
            <KeyRound className="h-3 w-3" aria-hidden="true" />
            Esqueci a senha
          </button>
          {showForgot && <p className="mt-1.5 text-slate-400">{FORGOT_PASSWORD_TEXT}</p>}
        </div>
      )}

      <div className="space-y-1.5 border-t border-slate-800 pt-4">
        <button
          type="button"
          onClick={() => void goAnonymous()}
          disabled={busy || captchaMissing}
          className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-slate-700 px-4 py-2 text-sm font-semibold text-slate-300 hover:border-amber-500 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <UserRound className="h-4 w-4" aria-hidden="true" />
          Continuar sem conta
        </button>
        <p className="text-xs text-slate-500">{ANONYMOUS_WARNING}</p>
      </div>
    </section>
  );
}
