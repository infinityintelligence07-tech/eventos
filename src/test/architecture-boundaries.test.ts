import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Fronteira da C-mínima e dos pools.
// Fora da allowlist, src de produção não importa o db/pool da DATABASE_URL (client.ts) e não escreve em core.*.
// O job de colaboradores só cria o repositório com worker.db e não tem SQL próprio em core.* nem em pessoa_*.

const SRC = path.resolve(import.meta.dirname, "..");

/** Quem pode importar `db` ou `pool` de client.ts: leitura e saúde. A escrita do job vai pelo worker. */
const IMPORTADORES_DO_POOL_GERAL = new Set([
  path.join("core", "db", "processo.ts"),
  path.join("core", "db", "health.ts"),
  path.join("jobs", "cli-sincronizar-turmas.ts"),
  path.join("core", "db", "leitura.ts"),
]);

/** Escrita direta em core.* no código de produção. Vazia: a função do Dados é o único caminho, e ela não está neste repositório. */
const ESCRITA_DIRETA_EM_CORE = new Set<string>();

const ARQUIVOS_DO_JOB = [
  path.join("jobs", "sincronizar-colaboradores.ts"),
  path.join("jobs", "sincronizar-colaboradores-job.ts"),
  path.join("jobs", "cli-sincronizar-colaboradores.ts"),
  path.join("modules", "pessoas", "repository", "colaboradores-repository.ts"),
];

const ESCRITA_CORE_SQL = /\b(insert\s+into|update|delete\s+from)\s+core\./i;
const ESCRITA_CORE_DRIZZLE = /\.(insert|update|delete)\(\s*(usuario|pessoa|polo|vinculo|perfil|usuarioPerfil)\b/;
const ESCRITA_PESSOA = /\b(insert\s+into|update|delete\s+from)\s+(eventos\.)?pessoa_/i;

function listar(diretorio: string): string[] {
  const saida: string[] = [];
  for (const nome of readdirSync(diretorio)) {
    if (nome === "node_modules" || nome === ".next" || nome === "migrations" || nome === "__tests__") continue;
    const caminho = path.join(diretorio, nome);
    if (statSync(caminho).isDirectory()) saida.push(...listar(caminho));
    else if (/\.tsx?$/.test(nome) && !nome.endsWith(".test.ts") && !nome.endsWith(".test.tsx")) saida.push(caminho);
  }
  return saida;
}

function relativo(caminho: string): string {
  return path.relative(SRC, caminho);
}

function semComentario(texto: string): string {
  return texto.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function importaPoolGeral(texto: string): boolean {
  const limpo = semComentario(texto);
  for (const achado of limpo.matchAll(/import\s+(?:type\s+)?\{([^}]+)\}\s+from\s+["']([^"']+)["']/g)) {
    const origem = achado[2] ?? "";
    if (origem !== "@/core/db/client" && origem !== "./client" && !origem.endsWith("/core/db/client")) continue;
    const nomes = (achado[1] ?? "").split(",").map((nome) => nome.trim().split(/\s+as\s+/)[0]?.replace(/^type\s+/, "").trim());
    if (nomes.includes("db") || nomes.includes("pool")) return true;
  }
  for (const achado of limpo.matchAll(/(?:const|let)\s*\{([^}]+)\}\s*=\s*await\s+import\(\s*["'](?:@\/core\/db\/client|\.\/client)["']\s*\)/g)) {
    const nomes = (achado[1] ?? "").split(",").map((nome) => nome.trim());
    if (nomes.includes("db") || nomes.includes("pool")) return true;
  }
  if (/\(\s*await\s+import\(\s*["'](?:@\/core\/db\/client|\.\/client)["']\s*\)\s*\)\s*\.\s*(db|pool)\b/.test(limpo)) return true;
  return false;
}

const fontes = listar(SRC).map((caminho) => ({ caminho: relativo(caminho), texto: readFileSync(caminho, "utf8") }));

describe("fronteira dos pools e da escrita em core", () => {
  it("só a allowlist importa db/pool da DATABASE_URL", () => {
    const fora = fontes.filter((fonte) => importaPoolGeral(fonte.texto) && !IMPORTADORES_DO_POOL_GERAL.has(fonte.caminho)).map((fonte) => fonte.caminho);
    expect(fora).toEqual([]);
    for (const permitido of IMPORTADORES_DO_POOL_GERAL) {
      expect(fontes.some((fonte) => fonte.caminho === permitido && importaPoolGeral(fonte.texto))).toBe(true);
    }
  });

  it("a CLI de turmas usa o pool geral só para fechar", () => {
    const texto = fontes.find((fonte) => fonte.caminho === path.join("jobs", "cli-sincronizar-turmas.ts"))!.texto;
    const usos = semComentario(texto)
      .split("\n")
      .filter((linha) => /\bpool\b/.test(linha) && !linha.includes("import "));
    expect(usos.length).toBeGreaterThan(0);
    for (const linha of usos) expect(linha).toMatch(/pool\.end\(\)|!==\s*pool|worker\.pool/);
  });

  it("o repositório de colaboradores só é criado com worker.db", () => {
    const chamadas = fontes.flatMap((fonte) =>
      [...fonte.texto.matchAll(/(?<!function )criarRepositorioColaboradores\(([^)]*)\)/g)].map((achado) => ({
        arquivo: fonte.caminho,
        argumento: achado[1]?.trim(),
      })),
    );
    expect(chamadas.length).toBeGreaterThan(0);
    expect(chamadas).toEqual([{ arquivo: path.join("jobs", "sincronizar-colaboradores-job.ts"), argumento: "worker.db" }]);
  });

  it("não há escrita direta em core.* fora da allowlist", () => {
    const fora = fontes
      .filter((fonte) => !ESCRITA_DIRETA_EM_CORE.has(fonte.caminho) && (ESCRITA_CORE_SQL.test(fonte.texto) || ESCRITA_CORE_DRIZZLE.test(fonte.texto)))
      .map((fonte) => fonte.caminho);
    expect(fora).toEqual([]);
  });

  it("job, CLI e repositório não têm SQL próprio em core.* nem em pessoa_*", () => {
    const fora = fontes
      .filter((fonte) => ARQUIVOS_DO_JOB.includes(fonte.caminho))
      .filter((fonte) => ESCRITA_CORE_SQL.test(fonte.texto) || ESCRITA_CORE_DRIZZLE.test(fonte.texto) || ESCRITA_PESSOA.test(semComentario(fonte.texto)))
      .map((fonte) => fonte.caminho);
    expect(fora).toEqual([]);
    const repositorio = fontes.find((fonte) => fonte.caminho.endsWith("colaboradores-repository.ts"))!.texto;
    expect(repositorio).toContain("eventos.sincronizar_colaborador");
  });
});
