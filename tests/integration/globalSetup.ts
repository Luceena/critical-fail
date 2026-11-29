import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Deixa o Realtime do Supabase local **só privado** (equivalente a desligar
 * "Allow public access" no painel): `_realtime.tenants.private_only = true`.
 *
 * O ajuste fica aqui (setup dos testes) e no `supabase/README.md`, nunca em
 * `supabase/migrations/`: o schema `_realtime` é do Supabase, não do projeto.
 *
 * Roda a cada `npm run test:rls`, porque `npx supabase start` (ou um restart
 * do Realtime) volta o tenant para `private_only = false`.
 *
 * Só roda contra o stack do CLI (`npx supabase start`). Com
 * SUPABASE_TEST_URL definido, presume-se que o stack externo já está assim.
 */

function projectId(): string {
  const raw = readFileSync(
    path.resolve(import.meta.dirname, "../../supabase/config.jsonc"),
    "utf8",
  );
  const match = /"project_id"\s*:\s*"([^"]+)"/.exec(raw);
  if (!match?.[1]) {
    throw new Error("project_id não encontrado em supabase/config.jsonc.");
  }
  return match[1];
}

function docker(args: string[]): string {
  return execFileSync("docker", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export async function setup(): Promise<void> {
  if (process.env.SUPABASE_TEST_URL) {
    return;
  }
  const id = projectId();
  docker([
    "exec",
    `supabase_db_${id}`,
    "psql",
    // `_realtime` pertence ao Supabase: só o superusuário local altera.
    "-U",
    "supabase_admin",
    "-d",
    "postgres",
    "-tAc",
    "update _realtime.tenants set private_only = true where private_only is distinct from true",
  ]);
  // Não reiniciar o container do Realtime: ao subir, ele ressemeia o tenant
  // com `private_only = false`. A mudança no banco já vale sem restart.
}
