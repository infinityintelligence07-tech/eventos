import path from "node:path";

import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(import.meta.dirname, "../..");

async function erros(codigo: string, arquivo = "src/fluxos/pessoas/marca-falsa.ts"): Promise<string> {
  const eslint = new ESLint({ cwd: RAIZ });
  const [resultado] = await eslint.lintText(codigo, { filePath: path.join(RAIZ, arquivo) });
  return (resultado?.messages ?? []).map((mensagem) => mensagem.message).join("\n");
}

describe("marca da sessão no lint", () => {
  it("pega typeof qualificado, T[usuarioId] e alias", async () => {
    expect(await erros(`const staff = { usuarioId: "x" };\nexport const id = "x" as typeof staff.usuarioId;\n`)).toMatch(/typeof/);
    expect(await erros(`type Staff = { usuarioId: string };\nexport const id = "x" as Staff["usuarioId"];\n`)).toMatch(/usuarioId/);
    expect(await erros(`type Alias = UsuarioIdDaSessao;\nexport const id = "x" as Alias;\n`)).toMatch(/alias/);
  });

  it("não pega cast de outro campo", async () => {
    expect(await erros(`type Linha = { origem: string };\nexport const origem = "x" as Linha["origem"];\n`)).toBe("");
    expect(await erros(`const fetchReal = fetch;\nexport const f = fetchReal as typeof fetch;\n`)).toBe("");
  });
});
