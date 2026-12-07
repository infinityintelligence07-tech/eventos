import path from "node:path";
import { transformSync } from "esbuild";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    {
      name: "compilar-tsx-nos-testes",
      enforce: "pre",
      transform(codigo, id) {
        if (!id.endsWith(".tsx")) return;
        const resultado = transformSync(codigo, { loader: "tsx", jsx: "automatic", format: "esm", sourcefile: id });
        return { code: resultado.code, map: resultado.map };
      },
    },
  ],
  // O tsconfig do Next deixa jsx em "preserve". O Vitest (Vite 8) então não transforma o JSX e o teste do
  // componente não importa o .tsx. Este arquivo só muda o jsx na hora do teste; o build do Next continua no outro.
  tsconfig: "./vitest.tsconfig.json",
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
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
