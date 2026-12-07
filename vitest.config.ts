import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Os testes de tela importam TSX. O Oxc desta versão não transforma JSX com `jsx: preserve`.
  oxc: false,
  esbuild: { jsx: "automatic" },
  // O tsconfig do Next deixa jsx em "preserve". O Vitest (Vite 8) então não transforma o JSX e o teste do
  // componente não importa o .tsx. Este arquivo só muda o jsx na hora do teste; o build do Next continua no outro.
  tsconfig: "./vitest.tsconfig.json",
  // O tsconfig deixa `jsx: preserve` para o Next. Sem isto o Vitest não compila o JSX e o teste do componente não roda.
  oxc: { jsx: { runtime: "automatic" } },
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
