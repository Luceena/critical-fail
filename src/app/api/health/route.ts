import { connection, NextResponse } from "next/server";
import { getRuntimeMode, isSupabaseConfigured } from "@/lib/supabase";

/**
 * Endpoint leve de Keep-Alive e telemetria de saúde (`/api/health`).
 * Pode ser acionado por Vercel Cron para evitar hibernaçao de 7 dias no Supabase Free Tier.
 */
export async function GET() {
  await connection();

  const runtimeMode = getRuntimeMode();
  let supabasePing: "skipped" | "ok" | "unreachable" = "skipped";

  if (isSupabaseConfigured()) {
    try {
      const baseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!.trim().replace(
        /\/$/,
        "",
      );
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim();
      const response = await fetch(`${baseUrl}/rest/v1/`, {
        method: "HEAD",
        headers: {
          apikey: anonKey,
        },
        cache: "no-store",
      });
      supabasePing = response.ok ? "ok" : "unreachable";
    } catch {
      supabasePing = "unreachable";
    }
  }

  return NextResponse.json(
    {
      status: "ok",
      service: "tabletop-vtt",
      runtimeMode,
      supabasePing,
      timestamp: new Date().toISOString(),
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    },
  );
}
