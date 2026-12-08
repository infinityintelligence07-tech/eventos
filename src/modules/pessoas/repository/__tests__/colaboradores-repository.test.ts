import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { Db } from "@/core/db/database";
import type { PlanoDoColaborador } from "@/modules/pessoas";

import { type AcaoDoColaborador, camposDaFuncao, criarRepositorioColaboradores, RESULTADOS_DA_SINCRONIZACAO } from "../colaboradores-repository";

const PLANO: PlanoDoColaborador = {
  iamControlUserId: 42,
  email: "ana@exemplo.test",
  nome: "Ana Souza",
  telefone: "11900000000",
  ativo: false,
  escalavel: false,
  funcoesDoEventos: ["STAFF"],
};

const FONTE = readFileSync(path.resolve(import.meta.dirname, "../colaboradores-repository.ts"), "utf8");

function bancoQueDevolve(linha: Record<string, unknown> | undefined): Db {
  return {
    transaction: async (trabalho: (tx: { execute: () => Promise<{ rows: unknown[] }> }) => Promise<unknown>) =>
      trabalho({
        execute: async () => ({ rows: linha ? [linha] : [] }),
      }),
  } as unknown as Db;
}

describe("eventos.sincronizar_colaborador", () => {
  it("a fonte só chama a função, na ordem do plano, sem escrita em core nem em pessoa_*", () => {
    const chamada = FONTE.slice(FONTE.indexOf("eventos.sincronizar_colaborador("));
    const ordem = ["iamControlUserId", "email", "nome", "telefone", "ativo", "escalavel", "funcoesDoEventos"].map((campo) => chamada.indexOf(`plano.${campo}`));
    expect(ordem.every((posicao) => posicao >= 0)).toBe(true);
    expect([...ordem].sort((a, b) => a - b)).toEqual(ordem);
    expect(FONTE).toContain("::text[]");
    expect(FONTE).toContain("select resultado, usuario_id, pessoa_id, campos");
    expect(FONTE).not.toMatch(/\b(insert\s+into|update|delete\s+from)\s+core\./i);
    expect(FONTE).not.toMatch(/\b(insert\s+into|update|delete\s+from)\s+(eventos\.)?pessoa_/i);
    expect(FONTE).not.toMatch(/salvarColaborador\(plano,\s*agora\)/);
  });

  it("a lista fechada inclui EMAIL_EM_USO_APAGADO", () => {
    expect(RESULTADOS_DA_SINCRONIZACAO).toContain("EMAIL_EM_USO_APAGADO");
  });

  it.each(RESULTADOS_DA_SINCRONIZACAO)("mapeia %s", async (resultado) => {
    const repositorio = criarRepositorioColaboradores(
      bancoQueDevolve({ resultado, usuario_id: "11111111-1111-1111-1111-111111111111", pessoa_id: null, campos: ["usuario.telefone"] }),
    );
    await expect(repositorio.salvarColaborador(PLANO)).resolves.toEqual({
      resultado,
      usuarioId: "11111111-1111-1111-1111-111111111111",
      pessoaId: null,
      campos: ["usuario.telefone"],
    });
  });

  it("resultado fora da lista é erro e não ecoa o valor", async () => {
    const repositorio = criarRepositorioColaboradores(bancoQueDevolve({ resultado: "ana@exemplo.test", usuario_id: null, pessoa_id: null, campos: [] }));
    await expect(repositorio.salvarColaborador(PLANO)).rejects.toThrow(/fora da lista/);
    await expect(repositorio.salvarColaborador(PLANO)).rejects.not.toThrow(/ana@exemplo\.test/);
  });

  it("campos guarda nomes e descarta valor", () => {
    expect(camposDaFuncao(["ativo", "pessoa.nome_completo", "ana@exemplo.test", "11 90000-0000", ""])).toEqual(["ativo", "pessoa.nome_completo"]);
    expect(camposDaFuncao(null)).toEqual([]);
  });

  it("conflito com campos={ativo} devolve o nome do campo", async () => {
    const repositorio = criarRepositorioColaboradores(
      bancoQueDevolve({ resultado: "CONFLITO_DE_VINCULO" satisfies AcaoDoColaborador, usuario_id: null, pessoa_id: null, campos: ["ativo"] }),
    );
    await expect(repositorio.salvarColaborador(PLANO)).resolves.toMatchObject({ resultado: "CONFLITO_DE_VINCULO", campos: ["ativo"] });
  });
});
