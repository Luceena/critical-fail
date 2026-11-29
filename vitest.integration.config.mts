import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Testes de integração contra o Supabase local (RLS, RPCs e paridade TS × SQL).
 * Pré-requisito: `npx supabase start` (Docker). Executar com `npm run test:rls`.
 * Fora do `npm test` e do CI comum.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    // Realtime local só privado (ver tests/integration/globalSetup.ts)
    globalSetup: ["tests/integration/globalSetup.ts"],
    testTimeout: 20000,
    hookTimeout: 60000,
    // Os arquivos compartilham o mesmo banco; sequencial evita flutuação.
    fileParallelism: false,
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
