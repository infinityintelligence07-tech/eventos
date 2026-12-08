import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// new Pool e criarDb só nestes arquivos. urls.ts valida a URL; database.ts abre o pool.
// Os outros são os pontos que já montavam pool, mais os testes que abrem um banco descartável.

const SRC = path.resolve(import.meta.dirname, "..");

const NEW_POOL = new Set([
  path.join("core", "db", "database.ts"),
  path.join("test", "banco.ts"),
  path.join("core", "db", "__tests__", "leitura-papel.integracao.test.ts"),
  path.join("core", "db", "__tests__", "vagas-treinador.integracao.test.ts"),
]);

const CRIAR_DB = new Set([
  path.join("core", "db", "database.ts"),
  path.join("core", "db", "client.ts"),
  path.join("core", "db", "leitura.ts"),
  path.join("fluxos", "_base", "banco.ts"),
  path.join("test", "banco.ts"),
  path.join("core", "db", "__tests__", "vagas.test.ts"),
  path.join("fluxos", "_base", "__tests__", "base.integracao.test.ts"),
  path.join("fluxos", "_base", "__tests__", "producao.integracao.test.ts"),
]);

function arquivos(diretorio: string): string[] {
  const saida: string[] = [];
  for (const nome of readdirSync(diretorio)) {
    if (nome === "node_modules" || nome === ".next") continue;
    const caminho = path.join(diretorio, nome);
    if (statSync(caminho).isDirectory()) saida.push(...arquivos(caminho));
    else if (/\.(ts|tsx|mts|cts|js|mjs|cjs)$/.test(nome)) saida.push(caminho);
  }
  return saida;
}

describe("allowlist de pool", () => {
  const fontes = arquivos(SRC).map((caminho) => ({ relativo: path.relative(SRC, caminho), texto: readFileSync(caminho, "utf8") }));

  it("new Pool só na allowlist", () => {
    const fora = fontes.filter((fonte) => /new Pool\(/.test(fonte.texto) && !NEW_POOL.has(fonte.relativo)).map((fonte) => fonte.relativo);
    expect(fora).toEqual([]);
  });

  it("criarDb só na allowlist", () => {
    const fora = fontes.filter((fonte) => /criarDb\(/.test(fonte.texto) && !CRIAR_DB.has(fonte.relativo)).map((fonte) => fonte.relativo);
    expect(fora).toEqual([]);
  });
});
