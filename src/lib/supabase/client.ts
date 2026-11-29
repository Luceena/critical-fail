import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { RuntimeMode } from "@/types/vtt";

let browserClient: SupabaseClient | null = null;

/**
 * Verifica se as variáveis públicas do Supabase foram definidas no ambiente.
 * Caso não estejam configuradas, o VTT opera em modo local/demo sem falhar.
 */
export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  return Boolean(url && anonKey);
}

/**
 * Retorna o modo de execução ativo (`"supabase"` ou `"local-demo"`).
 */
export function getRuntimeMode(): RuntimeMode {
  return isSupabaseConfigured() ? "supabase" : "local-demo";
}

/**
 * Obtém instância singleton do cliente Supabase no navegador, ou `null` em modo demo local.
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }

  if (!browserClient) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!.trim();
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim();
    browserClient = createClient(url, anonKey, {
      realtime: {
        params: {
          // Limita eventos para respeitar confortavelmente a cota Free Tier
          eventsPerSecond: 20,
        },
      },
    });
  }

  return browserClient;
}

let realtimeAuthListening = false;

/**
 * Entrega o JWT da sessão ao Realtime (`realtime.setAuth`). Os canais são
 * privados: o Realtime avalia as policies de `realtime.messages` com esse
 * token ao assinar. Repete em `TOKEN_REFRESHED`/`SIGNED_IN`, para que um
 * papel alterado valha ao renovar o JWT.
 *
 * Chamar depois de garantir a sessão e ANTES de criar os canais.
 */
export async function syncRealtimeAuth(): Promise<void> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return;
  }
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (accessToken) {
    await supabase.realtime.setAuth(accessToken);
  }
  if (!realtimeAuthListening) {
    realtimeAuthListening = true;
    supabase.auth.onAuthStateChange((event, session) => {
      if ((event === "TOKEN_REFRESHED" || event === "SIGNED_IN") && session) {
        void supabase.realtime.setAuth(session.access_token);
      }
    });
  }
}
