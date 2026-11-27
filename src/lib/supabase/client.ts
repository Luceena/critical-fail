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
