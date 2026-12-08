import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ColaboradorRecebido } from "@/core/integrations/iam-control";
import { logger } from "@/core/logging";
import type { AcaoDoColaborador, LinhaDaSincronizacao, PlanoDoColaborador, RepositorioColaboradores } from "@/modules/pessoas";

import { executarHandlerDoJob, FalhaDoJobError } from "../falha-do-erro";
import { marcaDoIam } from "../marca-do-iam";
import { concluirRodadaDeColaboradores, registrarResumoDeColaboradores } from "../sincronizar-colaboradores-job";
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

  it("EMAIL_EM_USO_APAGADO entra na contagem e não vira falha nem leva o e-mail", async () => {
    const repo = repositorio({ "apagado@exemplo.test": linha("EMAIL_EM_USO_APAGADO" as AcaoDoColaborador) });
    const resumo = await rodar([colaborador({ id: 11, email: "apagado@exemplo.test", nome: "Conta Apagada" })], repo);
    expect(resumo.emailsEmUsoApagado).toBe(1);
    expect(resumo.falhas).toEqual([]);
    expect(resumo.criados).toBe(0);
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    concluirRodadaDeColaboradores(resumo);
    const texto = JSON.stringify([...info.mock.calls, ...warn.mock.calls, ...error.mock.calls, resumo]);
    expect(texto).not.toContain("apagado@exemplo.test");
    expect(texto).not.toContain("Conta Apagada");
    expect(texto).toContain("1");
    info.mockRestore();
    warn.mockRestore();
    error.mockRestore();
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
    expect(resumo.falhas).toEqual([{ iamControlUserId: 2, codigo: "42501", constraint: "desconhecida" }]);
    expect(JSON.stringify(resumo)).not.toContain("ruim@exemplo.test");
    expect(sqlstate(erroComCodigo("22023", "x"))).toBe("22023");
    expect(sqlstate(erroComCodigo("42501", "permission denied"))).toBe("42501");
  });

  it("40P01 e 55P03 refazem a chamada uma vez; a segunda vai para a trilha e a rodada termina com erro", async () => {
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

    let vezes55 = 0;
    const duas = repositorio({});
    duas.salvarColaborador = async () => {
      vezes55 += 1;
      throw erroComCodigo("55P03", "canceling statement due to lock timeout: ana@exemplo.test");
    };
    const resumo55 = await rodar([colaborador({ id: 1, email: "ana@exemplo.test" })], duas);
    expect(vezes55).toBe(2);
    expect(resumo55.falhasDeTrava).toEqual([{ iamControlUserId: 1, codigo: "55P03" }]);
    expect(JSON.stringify(resumo55.falhasDeTrava)).not.toContain("ana@exemplo.test");
    expect(() => concluirRodadaDeColaboradores(resumo55)).toThrow(/1 falha/);
  });

  it("a segunda 40P01 fica na trilha, os vizinhos seguem e a rodada termina com erro", async () => {
    const chamadas: string[] = [];
    const repo = repositorio({});
    repo.salvarColaborador = async (plano) => {
      chamadas.push(plano.email);
      if (plano.email === "meio@exemplo.test") throw erroComCodigo("40P01", "deadlock detected: meio@exemplo.test");
      return linha("CRIADO");
    };
    const lista = [
      colaborador({ id: 1, email: "um@exemplo.test" }),
      colaborador({ id: 424242, email: "meio@exemplo.test", nome: "Nome Do Meio", telefone: "11911112222" }),
      colaborador({ id: 3, email: "tres@exemplo.test" }),
    ];
    const resumo = await rodar(lista, repo);
    expect(chamadas).toEqual(["um@exemplo.test", "meio@exemplo.test", "meio@exemplo.test", "tres@exemplo.test"]);
    expect(resumo.criados).toBe(2);
    expect(resumo.falhasDeTrava).toEqual([{ iamControlUserId: 424242, codigo: "40P01" }]);
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    expect(() => concluirRodadaDeColaboradores(resumo)).toThrow(/1 falha\(s\) de trava/);
    const texto = JSON.stringify([...info.mock.calls, ...warn.mock.calls, ...error.mock.calls]);
    expect(texto).not.toContain("meio@exemplo.test");
    expect(texto).not.toContain("Nome Do Meio");
    expect(texto).not.toContain("11911112222");
    expect(texto).toContain("40P01");
    expect(texto).not.toContain("424242");
    info.mockRestore();
    warn.mockRestore();
    error.mockRestore();
  });

  it("42501 grava código, tabela e coluna, sem mensagem nem detalhe", async () => {
    const chamadas = ["debug", "error", "fatal", "info", "warn"] as const;
    const espias = chamadas.map((nivel) => vi.spyOn(logger, nivel).mockImplementation(() => undefined));
    const repo = repositorio({});
    repo.salvarColaborador = async () => {
      const causa = Object.assign(new Error("permission denied for fulano.teste@exemplo.invalid"), {
        code: "42501",
        detail: "Failing row contains (fulano.teste@exemplo.invalid).",
        hint: "Grant to fulano.teste@exemplo.invalid",
        where: "PL/pgSQL fulano.teste@exemplo.invalid",
        table: "usuario",
        column: "email",
        constraint: "usuario_email_check",
      });
      const externo = new Error("Failed query: fulano.teste@exemplo.invalid");
      externo.cause = causa;
      throw externo;
    };
    const resumo = await rodar([colaborador({ id: 7, email: "ana@exemplo.test" })], repo);
    expect(resumo.falhas).toEqual([
      { iamControlUserId: 7, codigo: "42501", constraint: "usuario_email_check", table: "usuario", column: "email" },
    ]);
    expect(() => concluirRodadaDeColaboradores(resumo)).not.toThrow();
    const texto = JSON.stringify({
      falhas: resumo.falhas,
      log: espias.flatMap((espia) => espia.mock.calls),
    });
    expect(texto).not.toContain("fulano.teste@exemplo.invalid");
    expect(texto).toContain("42501");
    expect(texto).toContain("usuario");
    expect(texto).toContain("email");
    for (const espia of espias) espia.mockRestore();
  });

  it("23505 grava só o código e a constraint, sem mensagem nem detalhe", async () => {
    // Uma tentativa só. A rodada não lança: o pg-boss marca sucesso. Message e detail ficam de fora.
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    let vezes = 0;
    const repo = repositorio({});
    repo.salvarColaborador = async () => {
      vezes += 1;
      const causa = Object.assign(new Error("duplicate key value violates unique constraint fulano.teste@exemplo.invalid"), {
        code: "23505",
        detail: "Key (email)=(fulano.teste@exemplo.invalid) already exists.",
        constraint: "usuario_email_unique",
      });
      const externo = new Error("Failed query: insert fulano.teste@exemplo.invalid");
      externo.cause = causa;
      throw externo;
    };
    const resumo = await rodar([colaborador({ id: 1, email: "ana@exemplo.test" })], repo);
    expect(vezes).toBe(1);
    expect(resumo.falhas).toEqual([{ iamControlUserId: 1, codigo: "23505", constraint: "usuario_email_unique" }]);
    expect(resumo.falhasDeTrava).toEqual([]);
    expect(() => concluirRodadaDeColaboradores(resumo)).not.toThrow();
    const texto = JSON.stringify({ falhas: resumo.falhas, log: [...info.mock.calls, ...warn.mock.calls, ...error.mock.calls] });
    expect(texto).not.toContain("fulano.teste@exemplo.invalid");
    expect(texto).toContain("23505");
    expect(texto).toContain("usuario_email_unique");
    info.mockRestore();
    warn.mockRestore();
    error.mockRestore();
  });

  it("22P02 no log leva só o código e a contagem, sem o valor nem o e-mail", async () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const repo = repositorio({});
    repo.salvarColaborador = async () => {
      const causa = Object.assign(new Error('invalid input syntax for type uuid: "nao-e-uuid" fulano.teste@exemplo.invalid'), {
        code: "22P02",
        detail: "Failing row contains (nao-e-uuid, fulano.teste@exemplo.invalid).",
        params: ["nao-e-uuid", "fulano.teste@exemplo.invalid"],
      });
      const externo = new Error("Failed query: nao-e-uuid fulano.teste@exemplo.invalid");
      externo.cause = causa;
      throw externo;
    };
    const resumo = await rodar(
      [colaborador({ id: 9, email: "ana@exemplo.test" }), colaborador({ id: 10, email: "fulano.teste@exemplo.invalid", nome: "   " })],
      repo,
    );
    expect(resumo.falhas).toEqual([{ iamControlUserId: 9, codigo: "22P02", constraint: "desconhecida" }]);
    expect(resumo.ignorados).toEqual([{ iamControlUserId: 10, motivo: "NOME_VAZIO" }]);
    concluirRodadaDeColaboradores(resumo);
    const texto = JSON.stringify([...error.mock.calls, ...warn.mock.calls]);
    expect(texto).toContain("22P02");
    expect(texto).toContain("NOME_VAZIO");
    expect(texto).not.toContain("nao-e-uuid");
    expect(texto).not.toContain("fulano.teste@exemplo.invalid");
    expect(texto).not.toContain("invalid input syntax");
    expect(texto).not.toContain("Failing row");
    const falhas = error.mock.calls.map((chamada) => chamada[0]).find((item) => JSON.stringify(item).includes("22P02")) as { codigos?: string[]; contagem?: number; erro?: unknown };
    expect(falhas.codigos).toEqual(["22P02"]);
    expect(falhas.contagem).toBe(1);
    expect(falhas).not.toHaveProperty("erro");
    info.mockRestore();
    warn.mockRestore();
    error.mockRestore();
  });

  it("23505 sem constraint grava desconhecida", async () => {
    const repo = repositorio({});
    repo.salvarColaborador = async () => {
      throw erroComCodigo("23505", "duplicate key fulano.teste@exemplo.invalid");
    };
    const resumo = await rodar([colaborador({ id: 4, email: "ana@exemplo.test" })], repo);
    expect(resumo.falhas).toEqual([{ iamControlUserId: 4, codigo: "23505", constraint: "desconhecida" }]);
    expect(JSON.stringify(resumo.falhas)).not.toContain("fulano.teste@exemplo.invalid");
  });

  it("54000 gera o alerta, não repete e o handler entrega um erro sem o e-mail", async () => {
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    let vezes = 0;
    const repo = repositorio({});
    repo.salvarColaborador = async () => {
      vezes += 1;
      throw erroComCodigo("54000", "limite de 50 desativações fulano.teste@exemplo.invalid");
    };
    const lancado = await executarHandlerDoJob(() =>
      rodar([colaborador({ id: 515151, email: "ana@exemplo.test", nome: "Nome Limite" })], repo),
    ).then(
      () => undefined,
      (erro: unknown) => erro,
    );
    expect(lancado).toBeInstanceOf(FalhaDoJobError);
    expect(vezes).toBe(1);
    expect(textoDoErro(lancado)).not.toContain("fulano.teste@exemplo.invalid");
    expect(textoDoErro(lancado)).not.toContain("515151");
    const texto = JSON.stringify(error.mock.calls);
    expect(texto).toContain("sincronizacao.limite_desativacao_atingido");
    expect(texto).toContain("54000");
    expect(texto).not.toContain("fulano.teste@exemplo.invalid");
    expect(texto).not.toContain("515151");
    expect(texto).not.toContain("Nome Limite");
    error.mockRestore();
  });

  it("resultado desconhecido derrubado pelo repositório vira falha, não sucesso", async () => {
    const repo: RepositorioColaboradores = {
      salvarColaborador: async () => {
        throw new Error("Resultado de eventos.sincronizar_colaborador fora da lista.");
      },
    };
    const resumo = await rodar([colaborador({ id: 1, email: "ana@exemplo.test" })], repo);
    expect(resumo.criados).toBe(0);
    expect(resumo.falhas).toEqual([{ iamControlUserId: 1, codigo: "desconhecido", constraint: "desconhecida" }]);
    expect(JSON.stringify(resumo.falhas)).not.toContain("fora da lista");
    expect(resumo.parametrosInvalidos).toBe(0);
  });
});

function textoDoErro(erro: unknown): string {
  const partes: unknown[] = [];
  const vistos = new Set<unknown>();
  let atual: unknown = erro;
  while (atual && typeof atual === "object" && !vistos.has(atual)) {
    vistos.add(atual);
    if (atual instanceof Error) {
      const { message, name, stack, cause } = atual;
      partes.push({ ...atual, message, name, stack });
      atual = cause;
    } else {
      partes.push(atual);
      break;
    }
  }
  return JSON.stringify(partes);
}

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
      emailsEmUsoApagado: 0,
      escalaveis: 0,
      campos: ["ativo"],
      ignorados: [],
      falhas: [],
      falhasDeTrava: [],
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

  it("o id do IAM não aparece no logger", () => {
    const anterior = process.env.EVENTOS_LOG_HMAC_KEY;
    delete process.env.EVENTOS_LOG_HMAC_KEY;
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const resumo: ResumoColaboradores = {
      lidos: 1,
      criados: 0,
      atualizados: 0,
      desativados: 0,
      semMudanca: 0,
      inativosIgnorados: 0,
      conflitosDeVinculo: 0,
      reativacoesBloqueadas: 0,
      emailsEmUsoApagado: 0,
      escalaveis: 0,
      campos: [],
      ignorados: [{ iamControlUserId: 424242, motivo: "EMAIL_INVALIDO" }],
      falhas: [{ iamControlUserId: 424242, codigo: "23505", constraint: "usuario_email_unique" }],
      falhasDeTrava: [{ iamControlUserId: 424242, codigo: "40P01" }],
      parametrosInvalidos: 0,
    };
    registrarResumoDeColaboradores(resumo);
    const texto = JSON.stringify([...info.mock.calls, ...warn.mock.calls, ...error.mock.calls]);
    expect(texto).not.toContain("424242");
    expect(texto).not.toContain("marcas");
    expect(texto).toContain("23505");
    expect(texto).toContain("EMAIL_INVALIDO");
    expect(texto).toContain("40P01");
    if (anterior === undefined) delete process.env.EVENTOS_LOG_HMAC_KEY;
    else process.env.EVENTOS_LOG_HMAC_KEY = anterior;
  });

  it("com a chave, o log leva a marca truncada e não o id", () => {
    const anterior = process.env.EVENTOS_LOG_HMAC_KEY;
    process.env.EVENTOS_LOG_HMAC_KEY = "chave-de-teste";
    const info = vi.spyOn(logger, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    const resumo: ResumoColaboradores = {
      lidos: 1,
      criados: 0,
      atualizados: 0,
      desativados: 0,
      semMudanca: 0,
      inativosIgnorados: 0,
      conflitosDeVinculo: 0,
      reativacoesBloqueadas: 0,
      emailsEmUsoApagado: 0,
      escalaveis: 0,
      campos: [],
      ignorados: [],
      falhas: [{ iamControlUserId: 424242, codigo: "23505", constraint: "usuario_email_unique" }],
      falhasDeTrava: [],
      parametrosInvalidos: 0,
    };
    registrarResumoDeColaboradores(resumo);
    const texto = JSON.stringify([...info.mock.calls, ...warn.mock.calls, ...error.mock.calls]);
    expect(texto).toContain(marcaDoIam(424242, "chave-de-teste"));
    expect(texto).not.toContain("424242");
    if (anterior === undefined) delete process.env.EVENTOS_LOG_HMAC_KEY;
    else process.env.EVENTOS_LOG_HMAC_KEY = anterior;
  });
});
