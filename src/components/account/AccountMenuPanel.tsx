"use client";

import { type FormEvent, useState } from "react";
import { KeyRound, LogOut, Mail, ShieldAlert, UserPlus } from "lucide-react";
import { TurnstileWidget } from "@/components/vtt/TurnstileWidget";
import {
  AUTH_MESSAGES,
  MIN_PASSWORD_LENGTH,
  validateEmail,
  validatePassword,
} from "@/lib/auth/accountRules";
import { getTurnstileSiteKey } from "@/lib/supabase";
import { useAccountStore } from "@/store/useAccountStore";

const inputClass =
  "w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-amber-500 focus:outline-none";
const primaryBtn =
  "inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60";
const secondaryBtn =
  "inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded border border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-500 disabled:cursor-not-allowed disabled:opacity-60";

export const ANONYMOUS_SIGN_OUT_WARNING =
  "Sem conta, você não consegue voltar a esta sessão nem às mesas dela. Sair mesmo assim?";
export const LEAVE_ANONYMOUS_BEHIND_WARNING =
  "As mesas desta sessão anônima ficam para trás: nada é mesclado com a outra conta.";

type Mode = "idle" | "convert" | "email_taken" | "password" | "confirm_sign_out";

/**
 * Menu da conta (lobby e popover "Mesa", modo Supabase). Mostra o e-mail só
 * para o próprio usuário; em sessão anônima, oferece criar a conta sem perder
 * nada (mesmo user_id).
 */
export function AccountMenuPanel({ onSignedOut }: { onSignedOut?: () => void }) {
  const status = useAccountStore((s) => s.status);
  const email = useAccountStore((s) => s.email);
  const createAccount = useAccountStore((s) => s.createAccount);
  const signIn = useAccountStore((s) => s.signIn);
  const changePassword = useAccountStore((s) => s.changePassword);
  const signOut = useAccountStore((s) => s.signOut);

  const [mode, setMode] = useState<Mode>("idle");
  const [formEmail, setFormEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const turnstileSiteKey = getTurnstileSiteKey();

  if (status !== "anonymous" && status !== "email") {
    return null;
  }
  const isAnonymous = status === "anonymous";

  const reset = (next: Mode) => {
    setMode(next);
    setError(null);
    setSuccess(null);
    setPassword("");
    setNewPassword("");
    setConfirmPassword("");
  };

  const run = async <T,>(action: () => Promise<T>): Promise<T> => {
    setBusy(true);
    setError(null);
    try {
      return await action();
    } finally {
      setBusy(false);
    }
  };

  const submitConvert = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = validateEmail(formEmail) ?? validatePassword(password);
    if (problem) {
      setError(problem);
      return;
    }
    const result = await run(() => createAccount(formEmail, password));
    if (result.ok) {
      reset("idle");
      setSuccess("Conta criada. Suas mesas agora acompanham este e-mail.");
    } else if (result.code === "email_taken") {
      setMode("email_taken");
      setError(null);
    } else {
      setError(result.error);
    }
  };

  const submitSignInExisting = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = await run(() =>
      signIn(formEmail, password, captchaToken ?? undefined),
    );
    if (result.ok) {
      reset("idle");
      onSignedOut?.();
    } else {
      setError(result.error);
    }
  };

  const submitPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const problem = validatePassword(newPassword);
    if (problem) {
      setError(problem);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(AUTH_MESSAGES.passwordMismatch);
      return;
    }
    const result = await run(() => changePassword(password, newPassword));
    if (result.ok) {
      reset("idle");
      setSuccess("Senha alterada.");
    } else {
      setError(result.error);
    }
  };

  const doSignOut = async () => {
    setBusy(true);
    await signOut();
    setBusy(false);
    reset("idle");
    onSignedOut?.();
  };

  return (
    <div className="space-y-2.5 text-sm">
      <span className="label-caps block">Sua conta</span>
      {isAnonymous ? (
        <p className="inline-flex items-center gap-1.5 rounded bg-slate-800 px-2 py-1 text-xs font-bold text-slate-200 ring-1 ring-slate-600">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
          Conta anônima
        </p>
      ) : (
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-slate-300">
          <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          <span className="truncate" title={email ?? undefined}>
            {email}
          </span>
        </p>
      )}

      {success && (
        <p role="status" className="text-xs text-emerald-300">
          {success}
        </p>
      )}

      {isAnonymous && mode === "idle" && (
        <button type="button" className={primaryBtn} onClick={() => reset("convert")}>
          <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
          Criar conta para não perder suas mesas
        </button>
      )}

      {mode === "convert" && (
        <form onSubmit={(e) => void submitConvert(e)} className="space-y-1.5" noValidate>
          <p className="text-xs text-slate-400">
            Mantém esta sessão: mesmas mesas, papéis e fichas.
          </p>
          <input
            type="email"
            aria-label="E-mail"
            autoComplete="email"
            placeholder="nome@exemplo.com"
            value={formEmail}
            onChange={(e) => setFormEmail(e.target.value)}
            className={inputClass}
          />
          <input
            type="password"
            aria-label="Senha"
            autoComplete="new-password"
            placeholder={`Senha (mínimo ${MIN_PASSWORD_LENGTH})`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className={secondaryBtn} onClick={() => reset("idle")}>
              Cancelar
            </button>
            <button type="submit" className={primaryBtn} disabled={busy}>
              Criar conta
            </button>
          </div>
        </form>
      )}

      {mode === "email_taken" && (
        <form
          onSubmit={(e) => void submitSignInExisting(e)}
          className="space-y-1.5"
          noValidate
        >
          <p className="text-xs text-slate-300">
            {AUTH_MESSAGES.emailTaken} Para usá-la, entre com ela.
          </p>
          <p className="text-xs text-amber-300">{LEAVE_ANONYMOUS_BEHIND_WARNING}</p>
          <input
            type="password"
            aria-label="Senha da conta existente"
            autoComplete="current-password"
            placeholder="Senha da conta existente"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
          {turnstileSiteKey && (
            <TurnstileWidget siteKey={turnstileSiteKey} onToken={setCaptchaToken} />
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className={secondaryBtn} onClick={() => reset("convert")}>
              Usar outro e-mail
            </button>
            <button type="submit" className={primaryBtn} disabled={busy}>
              Entrar com essa conta
            </button>
          </div>
        </form>
      )}

      {!isAnonymous && mode === "idle" && (
        <button type="button" className={secondaryBtn} onClick={() => reset("password")}>
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
          Trocar senha
        </button>
      )}

      {mode === "password" && (
        <form onSubmit={(e) => void submitPassword(e)} className="space-y-1.5" noValidate>
          <input
            type="password"
            aria-label="Senha atual"
            autoComplete="current-password"
            placeholder="Senha atual"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
          />
          <input
            type="password"
            aria-label="Senha nova"
            autoComplete="new-password"
            placeholder={`Senha nova (mínimo ${MIN_PASSWORD_LENGTH})`}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className={inputClass}
          />
          <input
            type="password"
            aria-label="Confirme a senha nova"
            autoComplete="new-password"
            placeholder="Confirme a senha nova"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={inputClass}
          />
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className={secondaryBtn} onClick={() => reset("idle")}>
              Cancelar
            </button>
            <button type="submit" className={primaryBtn} disabled={busy}>
              Salvar senha
            </button>
          </div>
        </form>
      )}

      {mode === "confirm_sign_out" ? (
        <div className="space-y-1.5">
          <p className="text-xs text-amber-300">{ANONYMOUS_SIGN_OUT_WARNING}</p>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className={secondaryBtn} onClick={() => reset("idle")}>
              Cancelar
            </button>
            <button
              type="button"
              className={secondaryBtn}
              disabled={busy}
              onClick={() => void doSignOut()}
            >
              Sair mesmo assim
            </button>
          </div>
        </div>
      ) : (
        mode === "idle" && (
          <button
            type="button"
            className={secondaryBtn}
            disabled={busy}
            onClick={() =>
              isAnonymous ? reset("confirm_sign_out") : void doSignOut()
            }
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sair
          </button>
        )
      )}

      {error && (
        <p role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
}
