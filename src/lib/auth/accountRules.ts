/**
 * Regras de conta (e-mail e senha) e mensagens em PT-BR. Puro: sem React,
 * DOM ou cliente Supabase.
 */

/** Mesmo valor do painel (Authentication → Password) e de supabase/config.jsonc. */
export const MIN_PASSWORD_LENGTH = 8;
/** O bcrypt do Supabase Auth considera no máximo 72 bytes. */
export const MAX_PASSWORD_BYTES = 72;

export const AUTH_MESSAGES = {
  invalidEmail: "Informe um e-mail válido (ex.: nome@exemplo.com).",
  shortPassword: `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
  longPassword: "A senha pode ter no máximo 72 caracteres.",
  passwordMismatch: "As senhas não coincidem.",
  invalidCredentials: "E-mail ou senha incorretos.",
  wrongCurrentPassword: "A senha atual está incorreta.",
  emailTaken: "Este e-mail já tem uma conta.",
  rateLimited: "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.",
  samePassword: "A senha nova precisa ser diferente da atual.",
  reauthenticationNeeded:
    "O servidor pediu uma confirmação por e-mail para trocar a senha, mas o envio de e-mails ainda não está configurado. Fale com o administrador.",
  captchaFailed: "Verificação de captcha falhou. Tente novamente.",
  emailLoginDisabled: "O login por e-mail está desativado no servidor.",
  network: "Sem conexão com o servidor.",
  generic: "Não foi possível concluir. Tente novamente.",
} as const;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** `null` quando válido; senão a mensagem de erro. */
export function validateEmail(raw: string): string | null {
  const email = raw.trim();
  if (email.length === 0 || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return AUTH_MESSAGES.invalidEmail;
  }
  return null;
}

/** `null` quando válida; senão a mensagem de erro. */
export function validatePassword(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return AUTH_MESSAGES.shortPassword;
  }
  if (new TextEncoder().encode(password).length > MAX_PASSWORD_BYTES) {
    return AUTH_MESSAGES.longPassword;
  }
  return null;
}

export interface AuthErrorLike {
  code?: string | undefined;
  status?: number | undefined;
}

export function isEmailTakenError(error: AuthErrorLike): boolean {
  return error.code === "email_exists" || error.code === "user_already_exists";
}

/** Traduz um erro do Supabase Auth (`AuthError.code` / `status`). */
export function mapAuthError(error: AuthErrorLike): string {
  if (isEmailTakenError(error)) {
    return AUTH_MESSAGES.emailTaken;
  }
  switch (error.code) {
    case "invalid_credentials":
      return AUTH_MESSAGES.invalidCredentials;
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return AUTH_MESSAGES.rateLimited;
    case "weak_password":
      return AUTH_MESSAGES.shortPassword;
    case "email_address_invalid":
      return AUTH_MESSAGES.invalidEmail;
    case "reauthentication_needed":
    case "reauthentication_not_valid":
      return AUTH_MESSAGES.reauthenticationNeeded;
    case "same_password":
      return AUTH_MESSAGES.samePassword;
    case "captcha_failed":
      return AUTH_MESSAGES.captchaFailed;
    case "email_provider_disabled":
    case "signup_disabled":
      return AUTH_MESSAGES.emailLoginDisabled;
    default:
      break;
  }
  if (error.status === 429) {
    return AUTH_MESSAGES.rateLimited;
  }
  if (error.status === 0) {
    return AUTH_MESSAGES.network;
  }
  return AUTH_MESSAGES.generic;
}
