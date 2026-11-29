import { describe, expect, it } from "vitest";
import {
  AUTH_MESSAGES,
  MIN_PASSWORD_LENGTH,
  isEmailTakenError,
  mapAuthError,
  validateEmail,
  validatePassword,
} from "./accountRules";

describe("validateEmail", () => {
  it.each(["lyra@exemplo.com", "  thorin.f@mesa.com.br  ", "a+b@c.io"])("aceita %s", (email) => {
    expect(validateEmail(email)).toBeNull();
  });

  it.each(["", "lyra", "lyra@", "@exemplo.com", "lyra@exemplo", "ly ra@exemplo.com"])(
    "recusa %j",
    (email) => {
      expect(validateEmail(email)).toBe(AUTH_MESSAGES.invalidEmail);
    },
  );
});

describe("validatePassword", () => {
  it("exige no mínimo 8 caracteres", () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(validatePassword("1234567")).toBe(AUTH_MESSAGES.shortPassword);
    expect(validatePassword("12345678")).toBeNull();
  });

  it("recusa senha longa demais (limite do bcrypt: 72 bytes)", () => {
    expect(validatePassword("a".repeat(73))).toBe(AUTH_MESSAGES.longPassword);
  });
});

describe("mapAuthError", () => {
  it.each([
    [{ code: "invalid_credentials", status: 400 }, AUTH_MESSAGES.invalidCredentials],
    [{ code: "user_already_exists", status: 422 }, AUTH_MESSAGES.emailTaken],
    [{ code: "email_exists", status: 422 }, AUTH_MESSAGES.emailTaken],
    [{ code: "over_request_rate_limit", status: 429 }, AUTH_MESSAGES.rateLimited],
    [{ status: 429 }, AUTH_MESSAGES.rateLimited],
    [{ code: "weak_password", status: 422 }, AUTH_MESSAGES.shortPassword],
    [{ code: "email_address_invalid", status: 400 }, AUTH_MESSAGES.invalidEmail],
    [{ code: "reauthentication_needed", status: 401 }, AUTH_MESSAGES.reauthenticationNeeded],
    [{ code: "same_password", status: 422 }, AUTH_MESSAGES.samePassword],
    [{ code: "captcha_failed", status: 400 }, AUTH_MESSAGES.captchaFailed],
    [{ code: "email_provider_disabled", status: 422 }, AUTH_MESSAGES.emailLoginDisabled],
    [{ status: 0 }, AUTH_MESSAGES.network],
    [{ code: "algo_novo", status: 500 }, AUTH_MESSAGES.generic],
  ])("%j → mensagem em PT-BR", (error, message) => {
    expect(mapAuthError(error)).toBe(message);
  });

  it("reconhece e-mail já usado por outra conta", () => {
    expect(isEmailTakenError({ code: "email_exists" })).toBe(true);
    expect(isEmailTakenError({ code: "user_already_exists" })).toBe(true);
    expect(isEmailTakenError({ code: "invalid_credentials" })).toBe(false);
  });
});
