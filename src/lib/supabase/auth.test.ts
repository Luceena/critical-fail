import { beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_MESSAGES } from "@/lib/auth/accountRules";

/**
 * Funções de conta com um cliente Supabase falso: qual chamada do Auth cada
 * caminho usa e como os erros chegam ao usuário.
 */

const fake = vi.hoisted(() => {
  const state = {
    session: null as null | {
      access_token: string;
      user: { id: string; email?: string; is_anonymous?: boolean };
    },
  };
  const auth = {
    getSession: vi.fn(() => Promise.resolve({ data: { session: state.session } })),
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    updateUser: vi.fn(),
    signOut: vi.fn(() => Promise.resolve({ error: null })),
    onAuthStateChange: vi.fn(),
  };
  const client = { auth, realtime: { setAuth: vi.fn(() => Promise.resolve()) } };
  return { state, auth, client };
});

vi.mock("./client", () => ({
  getSupabaseBrowserClient: () => fake.client,
  syncRealtimeAuth: () => Promise.resolve(),
}));

const {
  changePassword,
  convertAnonymousAccount,
  createEmailAccount,
  getAccountInfo,
  signInWithEmail,
  signOutAccount,
} = await import("./auth");

const authError = (code: string, status = 400) => ({ code, status, message: code });

beforeEach(() => {
  vi.clearAllMocks();
  fake.state.session = null;
});

function anonymousSession(): void {
  fake.state.session = {
    access_token: "t",
    user: { id: "u-anon", is_anonymous: true },
  };
}

function emailSession(): void {
  fake.state.session = {
    access_token: "t",
    user: { id: "u-1", email: "lyra@exemplo.com", is_anonymous: false },
  };
}

describe("getAccountInfo", () => {
  it("expõe o e-mail só da própria sessão e o estado anônimo", async () => {
    emailSession();
    expect(await getAccountInfo()).toEqual({
      userId: "u-1",
      email: "lyra@exemplo.com",
      isAnonymous: false,
      displayName: null,
    });
    anonymousSession();
    expect(await getAccountInfo()).toEqual({
      userId: "u-anon",
      email: null,
      isAnonymous: true,
      displayName: null,
    });
  });
});

describe("createEmailAccount", () => {
  it("em sessão anônima converte com updateUser (mesmo user_id), nunca signUp", async () => {
    anonymousSession();
    fake.auth.updateUser.mockResolvedValue({ data: { user: {} }, error: null });
    const res = await createEmailAccount(" lyra@exemplo.com ", "senha-forte-1", {
      displayName: "Lyra",
    });
    expect(res).toEqual({ ok: true });
    expect(fake.auth.updateUser).toHaveBeenCalledWith({
      email: "lyra@exemplo.com",
      password: "senha-forte-1",
      data: { display_name: "Lyra" },
    });
    expect(fake.auth.signUp).not.toHaveBeenCalled();
  });

  it("sem sessão cadastra com signUp", async () => {
    fake.auth.signUp.mockResolvedValue({
      data: { user: { id: "u-2" }, session: { access_token: "x" } },
      error: null,
    });
    expect(await createEmailAccount("thorin@exemplo.com", "senha-forte-1")).toEqual({
      ok: true,
    });
    expect(fake.auth.signUp).toHaveBeenCalledTimes(1);
    expect(fake.auth.updateUser).not.toHaveBeenCalled();
  });

  it("valida no cliente antes de chamar o servidor", async () => {
    const short = await createEmailAccount("lyra@exemplo.com", "1234567");
    expect(short).toEqual({ ok: false, error: AUTH_MESSAGES.shortPassword, code: "validation" });
    const bad = await createEmailAccount("lyra", "senha-forte-1");
    expect(bad).toEqual({ ok: false, error: AUTH_MESSAGES.invalidEmail, code: "validation" });
    expect(fake.auth.signUp).not.toHaveBeenCalled();
    expect(fake.auth.updateUser).not.toHaveBeenCalled();
  });

  it("e-mail já cadastrado no signUp vira email_taken", async () => {
    fake.auth.signUp.mockResolvedValue({
      data: { user: null, session: null },
      error: authError("user_already_exists", 422),
    });
    const res = await createEmailAccount("lyra@exemplo.com", "senha-forte-1");
    expect(res).toEqual({ ok: false, error: AUTH_MESSAGES.emailTaken, code: "email_taken" });
  });
});

describe("convertAnonymousAccount", () => {
  it("e-mail de outra conta: email_taken, sem tentar mesclar", async () => {
    anonymousSession();
    fake.auth.updateUser.mockResolvedValue({
      data: { user: null },
      error: authError("email_exists", 422),
    });
    const res = await convertAnonymousAccount("lyra@exemplo.com", "senha-forte-1");
    expect(res).toEqual({ ok: false, error: AUTH_MESSAGES.emailTaken, code: "email_taken" });
    expect(fake.auth.signInWithPassword).not.toHaveBeenCalled();
    expect(fake.auth.signUp).not.toHaveBeenCalled();
  });
});

describe("signInWithEmail", () => {
  it.each([
    ["invalid_credentials", 400, AUTH_MESSAGES.invalidCredentials],
    ["over_request_rate_limit", 429, AUTH_MESSAGES.rateLimited],
  ])("%s → mensagem clara", async (code, status, message) => {
    fake.auth.signInWithPassword.mockResolvedValue({
      data: { user: null, session: null },
      error: authError(code, status),
    });
    expect(await signInWithEmail("lyra@exemplo.com", "qualquer-coisa")).toEqual({
      ok: false,
      error: message,
      code: "auth",
    });
  });

  it("envia o captcha quando houver", async () => {
    fake.auth.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    await signInWithEmail("lyra@exemplo.com", "senha-forte-1", "tok");
    expect(fake.auth.signInWithPassword).toHaveBeenCalledWith({
      email: "lyra@exemplo.com",
      password: "senha-forte-1",
      options: { captchaToken: "tok" },
    });
  });
});

describe("changePassword", () => {
  it("confirma a senha atual antes de trocar", async () => {
    emailSession();
    fake.auth.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    fake.auth.updateUser.mockResolvedValue({ data: {}, error: null });
    expect(await changePassword("senha-atual-1", "senha-nova-22")).toEqual({ ok: true });
    expect(fake.auth.signInWithPassword).toHaveBeenCalledWith({
      email: "lyra@exemplo.com",
      password: "senha-atual-1",
    });
    expect(fake.auth.updateUser).toHaveBeenCalledWith({ password: "senha-nova-22" });
    const signInOrder = fake.auth.signInWithPassword.mock.invocationCallOrder[0]!;
    const updateOrder = fake.auth.updateUser.mock.invocationCallOrder[0]!;
    expect(signInOrder).toBeLessThan(updateOrder);
  });

  it("senha atual errada: não chama updateUser", async () => {
    emailSession();
    fake.auth.signInWithPassword.mockResolvedValue({
      data: {},
      error: authError("invalid_credentials"),
    });
    expect(await changePassword("errada-123", "senha-nova-22")).toEqual({
      ok: false,
      error: AUTH_MESSAGES.wrongCurrentPassword,
      code: "validation",
    });
    expect(fake.auth.updateUser).not.toHaveBeenCalled();
  });

  it("servidor exige reautenticação: explica que não há e-mail configurado", async () => {
    emailSession();
    fake.auth.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    fake.auth.updateUser.mockResolvedValue({
      data: {},
      error: authError("reauthentication_needed", 401),
    });
    expect(await changePassword("senha-atual-1", "senha-nova-22")).toEqual({
      ok: false,
      error: AUTH_MESSAGES.reauthenticationNeeded,
      code: "auth",
    });
  });

  it("conta anônima não troca senha", async () => {
    anonymousSession();
    const res = await changePassword("x", "senha-nova-22");
    expect(res.ok).toBe(false);
    expect(fake.auth.signInWithPassword).not.toHaveBeenCalled();
  });
});

describe("signOutAccount", () => {
  it("sai só deste navegador", async () => {
    await signOutAccount();
    expect(fake.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
