import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Os testes de tela importam TSX. O Oxc desta versão não transforma JSX com `jsx: preserve`.
  oxc: false,
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    // Os testes de integração criam e apagam bancos no mesmo Postgres; sob concorrência o DROP DATABASE demora.
    hookTimeout: 30_000,
    env: {
      NODE_ENV: "test",
      DATABASE_URL: "postgresql://postgres:postgres@localhost:5432/iam",
      LOG_LEVEL: "silent",
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
});
