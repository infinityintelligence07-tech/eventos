import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ColaboradorRecebido } from "@/core/integrations/iam-control";
import { logger } from "@/core/logging";
import type { AcaoDoColaborador, LinhaDaSincronizacao, PlanoDoColaborador, RepositorioColaboradores } from "@/modules/pessoas";

import { registrarResumoDeColaboradores } from "../sincronizar-colaboradores-job";
import { type ResumoColaboradores, sincronizarColaboradores, sqlstate } from "../sincronizar-colaboradores";

const colaborador = (mudanca: Partial<ColaboradorRecebido> & Pick<ColaboradorRecebido, "id" | "email">): ColaboradorRecebido => ({
  nome: `Pessoa ${mudanca.id}`,
  telefone: "11900000000",
  cidade: "Campinas",
  estado: "SP",
  setores: [],
  funcoes: ["STAFF"],
  ativo: true,
  atualizado_em: "2026-11-09T12:00:00Z",
  excluido_em: null,
  ...mudanca,
});

function linha(resultado: AcaoDoColaborador, campos: string[] = []): LinhaDaSincronizacao {
  return { resultado, usuarioId: null, pessoaId: null, campos };
}

function repositorio(porEmail: Record<string, LinhaDaSincronizacao | Error>): RepositorioColaboradores & { planos: PlanoDoColaborador[] } {
  const planos: PlanoDoColaborador[] = [];
  return {
    planos,
    async salvarColaborador(plano) {
      planos.push(plano);
      const resposta = porEmail[plano.email];
      if (!resposta) throw new Error("sem mock");
      if (resposta instanceof Error) throw resposta;
      return resposta;
    },
  };
}

function erroComCodigo(code: string, mensagem: string): Error {
  const causa = new Error(mensagem);
  (causa as { code?: string }).code = code;
  const externo = new Error("Failed query: select eventos.sincronizar_colaborador");
  externo.cause = causa;
  return externo;
}

async function rodar(lista: ColaboradorRecebido[], repo: RepositorioColaboradores) {
  return sincronizarColaboradores({
    iamControl: { listarColaboradores: async () => ({ total: lista.length, colaboradores: lista }) },
    colaboradores: repo,
  });
}

describe("sincronizarColaboradores", () => {
  it("conta os sete resultados e o escalável vem do plano", async () => {
    const repo = repositorio({
      "criado@exemplo.test": linha("CRIADO", ["usuario.email"]),
      "atualizado@exemplo.test": linha("ATUALIZADO", ["pessoa.nome_completo"]),
      "saiu@exemplo.test": linha("DESATIVADO", ["usuario.ativo"]),
      "igual@exemplo.test": linha("SEM_MUDANCA"),
      "novo-inativo@exemplo.test": linha("IGNORADO_INATIVO"),
      "conflito@exemplo.test": linha("CONFLITO_DE_VINCULO", ["ativo"]),
      "bloqueado@exemplo.test": linha("REATIVACAO_BLOQUEADA"),
    });
    const resumo = await rodar(
      [
        colaborador({ id: 1, email: "criado@exemplo.test", funcoes: ["STAFF"] }),
        colaborador({ id: 2, email: "atualizado@exemplo.test", funcoes: ["DJ"] }),
        colaborador({ id: 3, email: "saiu@exemplo.test", ativo: false }),
        colaborador({ id: 4, email: "igual@exemplo.test", funcoes: ["VENDEDOR"], setores: ["COMERCIAL"] }),
        colaborador({ id: 5, email: "novo-inativo@exemplo.test", ativo: false }),
        colaborador({ id: 6, email: "conflito@exemplo.test", funcoes: ["STAFF"] }),
        colaborador({ id: 7, email: "bloqueado@exemplo.test", funcoes: ["STAFF"] }),
        colaborador({ id: 8, email: "sem-arroba" }),
      ],
      repo,
    );
    expect(resumo).toMatchObject({
      lidos: 8,
      criados: 1,
      atualizados: 1,
      desativados: 1,
      semMudanca: 1,
      inativosIgnorados: 1,
      conflitosDeVinculo: 1,
      reativacoesBloqueadas: 1,
      // criado, atualizado, conflito e bloqueado são escaláveis no plano; vendedor e inativos não.
      escalaveis: 4,
      campos: ["ativo", "pessoa.nome_completo", "usuario.ativo", "usuario.email"],
      falhas: [],
      parametrosInvalidos: 0,
    });
    expect(resumo.ignorados).toEqual([{ iamControlUserId: 8, motivo: "EMAIL_INVALIDO" }]);
    expect(repo.planos).toHaveLength(7);
    expect(repo.planos[0]).not.toHaveProperty("agora");
  });

  it("conflito com campos={ativo} entra no resumo e não vira desativado", async () => {
    const repo = repositorio({ "ana@exemplo.test": linha("CONFLITO_DE_VINCULO", ["ativo"]) });
    const resumo = await rodar([colaborador({ id: 9, email: "ana@exemplo.test", ativo: false, funcoes: [] })], repo);
    expect(resumo.conflitosDeVinculo).toBe(1);
    expect(resumo.desativados).toBe(0);
    expect(resumo.campos).toEqual(["ativo"]);
    expect(JSON.stringify(resumo.campos)).not.toContain("@");
    expect(JSON.stringify(resumo.campos)).not.toContain("119");
  });

  it("22023 conta só o SQLSTATE e não se mistura com 42501", async () => {
    const repo = repositorio({
      "ruim@exemplo.test": erroComCodigo("22023", "parâmetro inválido: ruim@exemplo.test"),
      "negado@exemplo.test": erroComCodigo("42501", "permission denied for table usuario"),
    });
    const resumo = await rodar(
      [colaborador({ id: 1, email: "ruim@exemplo.test" }), colaborador({ id: 2, email: "negado@exemplo.test" })],
      repo,
    );
    expect(resumo.parametrosInvalidos).toBe(1);
    expect(resumo.falhas).toEqual([{ iamControlUserId: 2, erro: expect.stringContaining("permission denied") }]);
    expect(JSON.stringify(resumo)).not.toContain("ruim@exemplo.test");
    expect(sqlstate(erroComCodigo("22023", "x"))).toBe("22023");
    expect(sqlstate(erroComCodigo("42501", "permission denied"))).toBe("42501");
  });

  it("40P01 e 55P03 refazem a chamada uma vez; a segunda sobe sem o e-mail", async () => {
    let vezes = 0;
    const uma = repositorio({});
    uma.salvarColaborador = async (plano) => {
      uma.planos.push(plano);
      vezes += 1;
      if (vezes === 1) throw erroComCodigo("40P01", "deadlock detected: ana@exemplo.test");
      return linha("SEM_MUDANCA");
    };
    const resumo = await rodar([colaborador({ id: 1, email: "ana@exemplo.test" })], uma);
    expect(resumo.semMudanca).toBe(1);
    expect(uma.planos).toHaveLength(2);

    const duas = repositorio({});
    duas.salvarColaborador = async () => {
      throw erroComCodigo("55P03", "canceling statement due to lock timeout: ana@exemplo.test");
    };
    await expect(rodar([colaborador({ id: 1, email: "ana@exemplo.test" })], duas)).rejects.toThrow(/55P03/);
    await expect(rodar([colaborador({ id: 1, email: "ana@exemplo.test" })], duas)).rejects.toThrow(/não foi possível concluir/);
    try {
      await rodar([colaborador({ id: 1, email: "ana@exemplo.test" })], duas);
    } catch (erro: unknown) {
      expect(erro instanceof Error ? erro.message : "").not.toContain("ana@exemplo.test");
    }
  });

  it("23505 não ganha nova tentativa", async () => {
    let vezes = 0;
    const repo = repositorio({});
    repo.salvarColaborador = async () => {
      vezes += 1;
      throw erroComCodigo("23505", "duplicate key");
    };
    const resumo = await rodar([colaborador({ id: 1, email: "ana@exemplo.test" })], repo);
    expect(vezes).toBe(1);
    expect(resumo.falhas).toHaveLength(1);
    expect(resumo.semMudanca).toBe(0);
  });

  it("resultado desconhecido derrubado pelo repositório vira falha, não sucesso", async () => {
    const repo: RepositorioColaboradores = {
      salvarColaborador: async () => {
        throw new Error("Resultado de eventos.sincronizar_colaborador fora da lista.");
      },
    };
    const resumo = await rodar([colaborador({ id: 1, email: "ana@exemplo.test" })], repo);
    expect(resumo.criados).toBe(0);
    expect(resumo.falhas).toHaveLength(1);
    expect(resumo.falhas[0]?.erro).toMatch(/fora da lista/);
    expect(resumo.parametrosInvalidos).toBe(0);
  });
});

describe("registrarResumoDeColaboradores", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("aviso de conflito e de bloqueio leva tipo e contagem, sem dado pessoal", () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const resumo: ResumoColaboradores = {
      lidos: 2,
      criados: 0,
      atualizados: 0,
      desativados: 0,
      semMudanca: 0,
      inativosIgnorados: 0,
      conflitosDeVinculo: 3,
      reativacoesBloqueadas: 1,
      escalaveis: 0,
      campos: ["ativo"],
      ignorados: [],
      falhas: [],
      parametrosInvalidos: 2,
    };
    registrarResumoDeColaboradores(resumo);
    const avisos = warn.mock.calls.map((chamada) => chamada[0]);
    expect(avisos).toEqual([
      { componente: "sincronizar-colaboradores", tipo: "CONFLITO_DE_VINCULO", contagem: 3 },
      { componente: "sincronizar-colaboradores", tipo: "REATIVACAO_BLOQUEADA", contagem: 1 },
    ]);
    expect(error).toHaveBeenCalledWith(
      { componente: "sincronizar-colaboradores", sqlstate: "22023", contagem: 2 },
      "parâmetro inválido na sincronização de colaboradores",
    );
    const texto = JSON.stringify([...info.mock.calls, ...warn.mock.calls, ...error.mock.calls]);
    expect(texto).not.toContain("@");
    expect(texto).not.toContain("iamControl");
    expect(texto).toContain("ativo");
    expect(info).not.toHaveBeenCalledWith(expect.anything(), expect.stringContaining("ana@"));
  });
});
