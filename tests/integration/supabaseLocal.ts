import { execSync } from "node:child_process";
import {
  createClient,
  type PostgrestError,
  type SupabaseClient,
} from "@supabase/supabase-js";

/**
 * Conexão com o Supabase local (`npx supabase start`).
 * Usa SUPABASE_TEST_URL / SUPABASE_TEST_ANON_KEY se definidas; senão lê
 * `supabase status -o json`.
 */

interface LocalStatus {
  url: string;
  anonKey: string;
}

let cached: LocalStatus | null = null;

export function getLocalSupabase(): LocalStatus {
  if (cached) {
    return cached;
  }
  const envUrl = process.env.SUPABASE_TEST_URL;
  const envKey = process.env.SUPABASE_TEST_ANON_KEY;
  if (envUrl && envKey) {
    cached = { url: envUrl, anonKey: envKey };
    return cached;
  }
  let raw: string;
  try {
    raw = execSync("npx supabase status -o json", {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    throw new Error(
      "Supabase local não está rodando. Execute `npx supabase start` antes de `npm run test:rls`.",
    );
  }
  const jsonStart = raw.indexOf("{");
  const parsed: unknown = JSON.parse(raw.slice(jsonStart));
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    typeof (parsed as Record<string, unknown>).API_URL !== "string" ||
    typeof (parsed as Record<string, unknown>).ANON_KEY !== "string"
  ) {
    throw new Error("Saída inesperada de `supabase status -o json`.");
  }
  const record = parsed as Record<string, string>;
  cached = { url: record.API_URL!, anonKey: record.ANON_KEY! };
  return cached;
}

export function newClient(): SupabaseClient {
  const { url, anonKey } = getLocalSupabase();
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Cliente com um usuário anônimo novo. */
export async function newAnonymousUser(): Promise<{
  client: SupabaseClient;
  userId: string;
}> {
  const client = newClient();
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.user) {
    throw new Error(
      `signInAnonymously falhou (Anonymous Sign-in ativo em supabase/config.jsonc?): ${error?.message}`,
    );
  }
  return { client, userId: data.user.id };
}

/** Resultado de uma chamada que deve falhar; devolve o erro para asserções. */
export function expectError(result: {
  error: PostgrestError | null;
}): PostgrestError {
  if (!result.error) {
    throw new Error("Era esperado um erro, mas a chamada teve sucesso.");
  }
  return result.error;
}

export function expectOk<T>(result: {
  data: T | null;
  error: PostgrestError | null;
}): T {
  if (result.error) {
    throw new Error(
      `Chamada falhou: ${result.error.code} ${result.error.message}`,
    );
  }
  return result.data as T;
}
