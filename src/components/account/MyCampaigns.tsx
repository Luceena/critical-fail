"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Crown, DoorOpen, Loader2, Shield } from "lucide-react";
import { saveCampaignSummary } from "@/lib/realtime";
import { fetchMyCampaignsRemote, type MyCampaignEntry } from "@/lib/supabase";
import { cn } from "@/lib/utils";

/**
 * "Minhas mesas" (modo Supabase): campanhas em que o usuário é membro, lidas
 * do servidor — acompanham a conta entre dispositivos.
 */
export function MyCampaigns({ userId }: { userId: string }) {
  const router = useRouter();
  const [entries, setEntries] = useState<MyCampaignEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchMyCampaignsRemote().then((res) => {
      if (cancelled) {
        return;
      }
      if (res.ok) {
        setEntries(res.data);
        setError(null);
      } else {
        setEntries([]);
        setError(res.error);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return (
    <section
      aria-labelledby="my-campaigns-title"
      className="rounded-2xl border border-slate-800/80 bg-slate-900/40 p-5"
    >
      <h2
        id="my-campaigns-title"
        className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-300"
      >
        Minhas mesas
      </h2>

      {entries === null ? (
        <p className="inline-flex items-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Carregando suas mesas...
        </p>
      ) : entries.length === 0 ? (
        <p className="text-sm text-slate-400">
          {error ?? "Você ainda não participa de nenhuma mesa. Crie uma ou entre com um código."}
        </p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {entries.map(({ campaign, role, displayName }) => (
            <li
              key={campaign.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/80 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-100">
                  {campaign.name}
                </p>
                <p className="flex items-center gap-1.5 text-xs text-slate-400">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-bold",
                      role === "gm"
                        ? "bg-amber-900 text-amber-200"
                        : "bg-emerald-900 text-emerald-200",
                    )}
                  >
                    {role === "gm" ? (
                      <Crown className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Shield className="h-3 w-3" aria-hidden="true" />
                    )}
                    {role === "gm" ? "Mestre" : "Jogador"}
                  </span>
                  <span className="truncate">como {displayName}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  saveCampaignSummary(campaign);
                  router.push(`/campaign/${encodeURIComponent(campaign.id)}`);
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-500"
              >
                <DoorOpen className="h-3 w-3" aria-hidden="true" />
                Entrar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
