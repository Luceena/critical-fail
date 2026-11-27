"use client";

import { useEffect } from "react";
import {
  Compass,
  Database,
  Flame,
  Shield,
  Sparkles,
  Swords,
  WifiOff,
} from "lucide-react";
import { TacticalGridPreview, UnitToggle } from "@/components/vtt";
import { FEET_PER_SQUARE, formatDistance } from "@/engine/units";
import { getRuntimeMode } from "@/lib/supabase";
import { usePreferencesStore } from "@/store/usePreferencesStore";

interface TelemetrySample {
  id: string;
  label: string;
  ruleTag: string;
  canonicalFeet: number;
  note: string;
}

const TELEMETRY_SAMPLES: ReadonlyArray<TelemetrySample> = [
  {
    id: "square",
    label: "Quadrado Tático Padrão",
    ruleTag: "Escala Base (1 quad.)",
    canonicalFeet: FEET_PER_SQUARE,
    note: "Armazenado internamente como 5 ft no banco e engine.",
  },
  {
    id: "speed",
    label: "Deslocamento Base",
    ruleTag: "Espécie Média",
    canonicalFeet: 30,
    note: "6 quadrados de movimentação por turno.",
  },
  {
    id: "push",
    label: "Empurrão Tático",
    ruleTag: "Weapon Mastery: Push",
    canonicalFeet: 10,
    note: "Empurra criaturas Grandes ou menores em linha reta.",
  },
  {
    id: "emanation",
    label: "Aura de Proteção",
    ruleTag: "Emanation",
    canonicalFeet: 15,
    note: "Área ancorada na origem seguindo a regra 2024.",
  },
  {
    id: "exhaustion",
    label: "Exaustão (Nível 2)",
    ruleTag: "-4 D20 Tests",
    canonicalFeet: -10,
    note: "Reduz -5 ft por nível de Exaustão (1 a 6).",
  },
  {
    id: "spell-range",
    label: "Raio de Fogo / Alcance Longo",
    ruleTag: "Conjuração Arcana",
    canonicalFeet: 120,
    note: "24 quadrados de alcance no grid tático.",
  },
];

export function BootstrapDashboard() {
  const distanceUnit = usePreferencesStore((state) => state.distanceUnit);
  const runtimeMode = getRuntimeMode();

  useEffect(() => {
    void usePreferencesStore.persist.rehydrate();
  }, []);

  return (
    <div className="min-h-screen bg-[#070a12] text-slate-100 selection:bg-amber-500/30 selection:text-amber-200">
      {/* Fundo com grade sutil estilo mapa tático */}
      <div className="pointer-events-none fixed inset-0 bg-[linear-gradient(to_right,#1e293b24_1px,transparent_1px),linear-gradient(to_bottom,#1e293b24_1px,transparent_1px)] bg-[size:40px_40px]" />

      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-[#070a12]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400 shadow-sm">
              <Swords className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-slate-100">
                  TableTop VTT
                </span>
                <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                  D&amp;D 5.5e (2024)
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Fase 0 · Bootstrap &amp; Arquitetura Base
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {runtimeMode === "supabase" ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                Supabase Conectado
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-300"
                title="Variáveis do Supabase não definidas; operando em modo local/demo."
              >
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Modo Demo Local
              </span>
            )}

            <UnitToggle />
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex max-w-6xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-10">
        {/* Hero */}
        <section className="rounded-2xl border border-slate-800/90 bg-gradient-to-br from-slate-900/90 via-[#0b101d] to-slate-950 p-6 shadow-xl sm:p-8">
          <div className="max-w-3xl space-y-3">
            <p className="inline-flex items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-amber-400">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              Mesa Tática Ágil · Discord First · Free Tier Ready
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-50 sm:text-3xl">
              Combate tático fluido para D&amp;D 5.5e sem peso desnecessário.
            </h1>
            <p className="text-sm leading-relaxed text-slate-300 sm:text-base">
              Todo o motor interno armazena coordenadas e alcances de forma
              canônica em{" "}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-amber-300">
                feet
              </code>{" "}
              (onde{" "}
              <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-200">
                5 ft = 1 quadrado = 1,5 m
              </code>
              ). Alterne entre <strong>Pés (ft)</strong> e{" "}
              <strong>Metros (m)</strong> no topo da tela para inspecionar a
              conversão instantânea na grade e nos indicadores abaixo.
            </p>
          </div>
        </section>

        {/* Seção interativa: Grade Konva + Telemetria de Unidades */}
        <section className="grid gap-6 lg:grid-cols-12">
          <div className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 shadow-lg lg:col-span-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-200">
                  <Compass
                    className="h-4 w-4 text-amber-400"
                    aria-hidden="true"
                  />
                  Prévia do Canvas Tático 2D
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Renderizado com <code className="font-mono">react-konva</code>{" "}
                  via <code className="font-mono">next/dynamic (ssr: false)</code>
                </p>
              </div>
              <span className="rounded-md border border-slate-700 bg-slate-800/80 px-2.5 py-1 font-mono text-xs font-semibold text-amber-300">
                1 quad. = {formatDistance(FEET_PER_SQUARE, distanceUnit)}
              </span>
            </div>

            <div className="my-auto flex items-center justify-center py-2">
              <TacticalGridPreview distanceUnit={distanceUnit} />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 shadow-lg lg:col-span-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
                  Telemetria Espacial Canônica
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Formatação PT-BR em tempo real a partir de{" "}
                  <code className="font-mono">src/engine/units.ts</code>
                </p>
              </div>
              <span className="font-mono text-xs text-slate-400">
                Unidade ativa:{" "}
                <strong className="text-amber-300">
                  {distanceUnit.toUpperCase()}
                </strong>
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {TELEMETRY_SAMPLES.map((sample) => (
                <div
                  key={sample.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 transition-colors hover:border-slate-700"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-200">
                        {sample.label}
                      </span>
                      <span className="shrink-0 rounded bg-slate-800 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                        {formatDistance(sample.canonicalFeet, distanceUnit)}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-emerald-400">
                      {sample.ruleTag}
                    </p>
                  </div>
                  <p className="mt-2 text-[11px] leading-snug text-slate-400">
                    {sample.note}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Pilares da Arquitetura Fase 0 */}
        <section className="grid gap-4 md:grid-cols-3">
          <article className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-5">
            <div className="mb-2 flex items-center gap-2 text-amber-400">
              <Flame className="h-4 w-4" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-100">
                Regras D&amp;D 5.5e Nativo
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              Preparado para Exaustão de 1 a 6 (<code className="font-mono">-2 * nível</code>{" "}
              em D20 Tests e <code className="font-mono">-5 ft * nível</code> no
              deslocamento), CD de Concentração automática{" "}
              <code className="font-mono">max(10, floor(dano / 2))</code> e PV
              Temporários não cumulativos.
            </p>
          </article>

          <article className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-5">
            <div className="mb-2 flex items-center gap-2 text-emerald-400">
              <Shield className="h-4 w-4" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-100">
                Idioma Híbrido de Mesa
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              Interface, atributos e perícias em Português (PT-BR), preservando
              termos técnicos 2024 em Inglês:{" "}
              <span className="text-slate-200">
                Weapon Mastery (Cleave, Graze, Nick, Push, Sap, Slow, Topple,
                Vex), Heroic Inspiration, Emanation e Bastion
              </span>
              .
            </p>
          </article>

          <article className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-5">
            <div className="mb-2 flex items-center gap-2 text-sky-400">
              <Database className="h-4 w-4" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-100">
                Engenharia Free Tier
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              Compressão client-side para WebP antes de uploads, eventos
              Realtime com throttle (~60ms), escrita no Postgres apenas ao
              finalizar ações e fallback automático para Modo Demo Local sem
              variáveis de ambiente.
            </p>
          </article>
        </section>
      </main>
    </div>
  );
}
