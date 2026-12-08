import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { regrasVagasDaMigration } from "@/test/seeds";

import {
  ACAO_FUNCOES_DO_TIPO_ALTERADAS,
  ACAO_FUNCOES_DO_TIPO_RECUSADAS,
  AVISO_AO_DESLIGAR_FUNCAO,
  CODIGO_TREINADOR,
  funcoesParaAdicionar,
  funcaoPermitidaNoTipo,
  mensagemDaListaRecusada,
  MENSAGEM_LISTA_RECUSADA,
  normalizarCodigos,
  prepararFuncoesDoTipo,
  registroDaRecusa,
  registroDasFuncoesDoTipo,
  vagasDeTreinador,
  vagasTreinadorDaTela,
  vagasTreinadorGravadas,
} from "../funcoes-habilitadas";
import { planejarVagas } from "../plano-vagas";
import { calcularVagas, type DadosDoEvento, type EscaladosNoEvento, escaladosDe } from "../vagas";

const regras = regrasVagasDaMigration();

const MIGRATIONS = path.resolve(import.meta.dirname, "../../../../core/db/migrations");

/** Códigos ativos depois das migrations de dados, na ordem em que os arquivos rodam. */
function funcoesAtivasDasMigrations(): string[] {
  const arquivos = readdirSync(MIGRATIONS)
    .filter((nome) => /^\d+_.*\.sql$/.test(nome) && !nome.endsWith(".down.sql"))
    .sort();
  const ativas = new Set<string>();
  for (const nome of arquivos) {
    const sql = readFileSync(path.join(MIGRATIONS, nome), "utf8");
    for (const bloco of sql.matchAll(/INSERT INTO eventos\.funcao\b[\s\S]*?;/g)) {
      for (const encontrado of bloco[0].matchAll(/\('([A-Z0-9_]+)'/g)) ativas.add(encontrado[1]!);
    }
    for (const bloco of sql.matchAll(/DELETE FROM eventos\.funcao\b[\s\S]*?;/g)) {
      for (const encontrado of bloco[0].matchAll(/'([A-Z0-9_]+)'/g)) ativas.delete(encontrado[1]!);
    }
  }
  return [...ativas];
}

/** Regra de hoje: a 0002 sem as funções que a 0021 apagou. */
function regraDeHoje(regra: unknown, ativas: readonly string[]): unknown {
  if (!regra || typeof regra !== "object" || !("funcoes" in regra) || !Array.isArray(regra.funcoes)) return regra;
  const permitidas = new Set(ativas);
  return { ...regra, funcoes: regra.funcoes.filter((linha) => linha && typeof linha === "object" && "funcao" in linha && permitidas.has(String(linha.funcao))) };
}

/** Seed do ADR 0013: toda função ativa em todo tipo; TREINADOR só no ASM. */
function seedDoTipo(sigla: string, ativas: readonly string[]): string[] {
  return sigla === "ASM" ? [...ativas] : ativas.filter((codigo) => codigo !== CODIGO_TREINADOR);
}

const CENARIOS: { dados: DadosDoEvento; escalados?: EscaladosNoEvento }[] = [
  { dados: {} },
  { dados: { expectativa_publico: 420 } },
  { dados: { expectativa_publico: 420 }, escalados: escaladosDe([]) },
  { dados: { expectativa_publico: 310, pessoas_na_fila: 95 }, escalados: escaladosDe([]) },
  { dados: { expectativa_publico: 200, pessoas_na_fila: null } },
  {
    dados: { expectativa_publico: 100 },
    escalados: escaladosDe([
      { pessoaId: "ana", funcao: "DJ", status: "ACEITA" },
      { pessoaId: "ana", funcao: "FOTOGRAFO", status: "ACEITA" },
    ]),
  },
];

describe("equivalência com o seed (ADR 0013)", () => {
  const ativas = funcoesAtivasDasMigrations();

  it("o catálogo ativo tem Treinador e não tem mais Pai/mãe", () => {
    expect(ativas).toContain("TREINADOR");
    expect(ativas).toContain("STAFF");
    expect(ativas).not.toContain("PAI_MAE");
  });

  it("com o seed, calcularVagas é idêntico ao de hoje em todos os tipos", () => {
    expect(Object.keys(regras).length).toBeGreaterThan(0);
    for (const [sigla, regra] of Object.entries(regras)) {
      const hoje = regraDeHoje(regra, ativas);
      const habilitadas = seedDoTipo(sigla, ativas);
      if (sigla === "ASM") expect(habilitadas).toContain(CODIGO_TREINADOR);
      else expect(habilitadas).not.toContain(CODIGO_TREINADOR);
      for (const cenario of CENARIOS) {
        const deHoje = calcularVagas(hoje, cenario.dados, cenario.escalados);
        const comSeed = calcularVagas(hoje, cenario.dados, cenario.escalados, {
          funcoesHabilitadas: habilitadas,
          vagasTreinador: null,
        });
        expect(comSeed, sigla).toEqual(deHoje);
      }
    }
  });
});

describe("função fora da lista não gera vaga", () => {
  const asm = regras.ASM;

  it("ignora a entrada da regra e ainda calcula quem depende dela", () => {
    const resultado = calcularVagas(asm, { expectativa_publico: 420 }, escaladosDe([]), {
      funcoesHabilitadas: ["STAFF"],
    });
    expect(resultado.vagas.map((vaga) => vaga.funcao)).toEqual(["STAFF"]);
    expect(resultado.vagas[0]).toEqual({ funcao: "STAFF", quantidade: 18 });
    expect(resultado.pendencias).toEqual([]);
  });

  it("desligada e sem dado não vira pendência; quem depende e continua ligada, sim", () => {
    const resultado = calcularVagas(
      {
        funcoes: [
          { funcao: "STAFF", digitado: true },
          { funcao: "APOIO", formula: "2 * STAFF" },
        ],
      },
      {},
      undefined,
      { funcoesHabilitadas: ["APOIO"] },
    );
    expect(resultado.pendencias).toEqual([{ funcao: "APOIO", variavel: "STAFF" }]);
    expect(resultado.vagas).toEqual([]);
  });

  it("lista vazia não gera vaga nenhuma, nem Treinador com quantidade gravada", () => {
    // Tipo reativado ou função nascida depois do seed: funcoes_habilitadas fica {} até a líder habilitar.
    expect(
      calcularVagas(asm, { expectativa_publico: 420 }, escaladosDe([]), { funcoesHabilitadas: [], vagasTreinador: 4 }),
    ).toEqual({ vagas: [], pendencias: [] });
  });

  it("sem a lista, o cálculo de hoje não muda", () => {
    expect(calcularVagas(asm, { expectativa_publico: 420 }, escaladosDe([]))).toEqual(
      calcularVagas(asm, { expectativa_publico: 420 }, escaladosDe([]), undefined),
    );
  });
});

describe("vaga de Treinador", () => {
  const asm = regras.ASM;
  const dados = { expectativa_publico: 420 };
  const escalados = escaladosDe([]);

  it("gera quando o tipo contém TREINADOR e a quantidade está entre 1 e 500", () => {
    for (const quantidade of [1, 12, 500]) {
      const resultado = calcularVagas(asm, dados, escalados, { funcoesHabilitadas: [CODIGO_TREINADOR, "STAFF_LIDER", "STAFF", "DJ", "SOCIAL_MEDIA", "FOTOGRAFO", "CAMARIM"], vagasTreinador: quantidade });
      expect(resultado.vagas.at(-1)).toEqual({ funcao: CODIGO_TREINADOR, quantidade });
      expect(resultado.vagas.filter((vaga) => vaga.funcao === CODIGO_TREINADOR)).toHaveLength(1);
    }
  });

  it("não gera com vazio, zero, acima de 500 ou número quebrado", () => {
    for (const vagasTreinador of [null, undefined, 0, 501, -1, 1.5]) {
      const resultado = calcularVagas(asm, dados, escalados, { funcoesHabilitadas: [CODIGO_TREINADOR], vagasTreinador });
      expect(resultado.vagas.map((vaga) => vaga.funcao)).not.toContain(CODIGO_TREINADOR);
    }
  });

  it("desligado no tipo: sem vaga nova, mesmo com quantidade gravada", () => {
    const resultado = calcularVagas(asm, dados, escalados, { funcoesHabilitadas: ["STAFF_LIDER", "STAFF"], vagasTreinador: 8 });
    expect(resultado.vagas.map((vaga) => vaga.funcao)).not.toContain(CODIGO_TREINADOR);
    expect(resultado.pendencias).toEqual([]);
  });

  it("entrada de TREINADOR na regra não substitui a quantidade do evento", () => {
    const resultado = calcularVagas(
      { funcoes: [{ funcao: "TREINADOR", fixo: 9 }, { funcao: "DJ", fixo: 1 }] },
      {},
      undefined,
      { funcoesHabilitadas: ["TREINADOR", "DJ"], vagasTreinador: 2 },
    );
    expect(resultado.vagas).toEqual([
      { funcao: "DJ", quantidade: 1 },
      { funcao: "TREINADOR", quantidade: 2 },
    ]);
  });
});

describe("plano existente ao desligar a função", () => {
  const regra = { funcoes: [{ funcao: "DJ", fixo: 1 }, { funcao: "LIDER", fixo: 4 }] };
  const resultado = calcularVagas(regra, {}, undefined, { funcoesHabilitadas: ["LIDER"] });

  it("remove a linha REGRA sem convocação e sem confirmação", () => {
    const plano = planejarVagas([{ id: "dj", funcao: "DJ", quantidade: 1, convocacoes: 0 }], resultado);
    expect(plano.remover).toEqual([{ id: "dj", funcao: "DJ" }]);
    expect(plano.avisos).toEqual([]);
    expect(plano.inserir).toEqual([{ funcao: "LIDER", quantidade: 4 }]);
  });

  it("linha com gente permanece, com aviso", () => {
    const plano = planejarVagas([{ id: "dj", funcao: "DJ", quantidade: 1, convocacoes: 2 }], resultado);
    expect(plano.remover).toEqual([]);
    expect(plano.avisos).toEqual(["DJ: a regra não pede mais esta função, mas tem 2 convocação(ões); mantida"]);
  });

  it("linha confirmada permanece, com aviso", () => {
    const plano = planejarVagas([{ id: "dj", funcao: "DJ", quantidade: 1, convocacoes: 0, confirmada: true }], resultado);
    expect(plano.remover).toEqual([]);
    expect(plano.avisos).toEqual(["DJ: a regra não pede mais esta função, mas o número foi confirmado; mantida"]);
  });

  it("Treinador desligado não cria vaga e não avisa quando não havia linha", () => {
    const semTreinador = calcularVagas(regra, {}, undefined, { funcoesHabilitadas: ["LIDER"], vagasTreinador: 6 });
    const plano = planejarVagas([], semTreinador);
    expect(plano.inserir.map((item) => item.funcao)).not.toContain(CODIGO_TREINADOR);
    expect(plano.avisos).toEqual([]);
  });
});

describe("lista gravada no tipo", () => {
  it("em silêncio, só tira espaço, põe maiúsculas e não repete", () => {
    expect(normalizarCodigos([" dj ", "DJ", "dj"])).toMatchObject({ depois: ["DJ"], invalidos: 0, recebidos: 3, unicos: 1 });
  });

  it("código inválido não sai da lista em silêncio", () => {
    const normal = normalizarCodigos([" dj ", "DJ", "!!!", "", "A"]);
    expect(normal.depois).toEqual(["DJ"]);
    expect(normal.invalidos).toBe(3);
  });

  it("o CHECK da lista vira texto sem o SQL, e outro 23514 não", () => {
    const sql = 'update "eventos"."tipo_evento" set "funcoes_habilitadas" = \'{DJ,DJ}\'';
    const erro = {
      code: "23514",
      constraint: "tipo_evento_funcoes_habilitadas_check",
      message: `new row for relation violates check constraint "tipo_evento_funcoes_habilitadas_check" ${sql}`,
    };
    const mensagem = mensagemDaListaRecusada(erro);
    expect(mensagem).toBe(MENSAGEM_LISTA_RECUSADA);
    expect(mensagem).not.toContain("update");
    expect(mensagem).not.toContain("funcoes_habilitadas");
    expect(mensagemDaListaRecusada({ cause: { message: `check constraint "tipo_evento_funcoes_habilitadas_check" ${sql}` } })).toBe(MENSAGEM_LISTA_RECUSADA);
    expect(mensagemDaListaRecusada({ code: "23514", constraint: "evento_vagas_treinador_check", message: sql })).toBeNull();
    expect(mensagemDaListaRecusada({ code: "23514", message: sql })).toBeNull();
    expect(mensagemDaListaRecusada(new Error("outra coisa"))).toBeNull();
  });
});

describe("Adicionar função e a gravação da lista", () => {
  const ativas = [
    { codigo: "TREINADOR", nome: "Treinador" },
    { codigo: "DJ", nome: "DJ" },
    { codigo: "STAFF", nome: "Staff" },
  ];

  it("oferece só a interseção, na ordem das funções ativas", () => {
    expect(funcoesParaAdicionar(ativas, ["STAFF", "TREINADOR", "INEXISTENTE"])).toEqual([
      { codigo: "TREINADOR", nome: "Treinador" },
      { codigo: "STAFF", nome: "Staff" },
    ]);
  });

  it("o servidor recusa código fora da lista e aceita quando a lista ainda não foi lida", () => {
    expect(funcaoPermitidaNoTipo("DJ", ["STAFF"])).toBe(false);
    expect(funcaoPermitidaNoTipo("STAFF", ["STAFF"])).toBe(true);
    expect(funcaoPermitidaNoTipo("DJ", [])).toBe(false);
  });

  it("ao salvar, normaliza em silêncio e desligar avisa, sem olhar escala aberta", () => {
    const preparado = prepararFuncoesDoTipo(["DJ", "PALCO", "STAFF", "DJ"], [" staff ", "LIDER", "STAFF"], ["DJ", "STAFF", "LIDER", "TREINADOR"]);
    expect(preparado).toEqual({ ok: true, depois: ["STAFF", "LIDER"], desligadas: ["DJ", "PALCO"], aviso: AVISO_AO_DESLIGAR_FUNCAO });
    expect(prepararFuncoesDoTipo(["STAFF"], ["STAFF", "DJ"], ["STAFF", "DJ"])).toMatchObject({ ok: true, aviso: null });
  });

  it("lista vazia escolhida pela líder continua válida", () => {
    expect(prepararFuncoesDoTipo(["DJ"], [], ["DJ"])).toEqual({
      ok: true,
      depois: [],
      desligadas: ["DJ"],
      aviso: AVISO_AO_DESLIGAR_FUNCAO,
    });
  });

  it("código inválido, código inativo, mais de 80 e lista só de lixo recusam com contagem", () => {
    const invalido = prepararFuncoesDoTipo(["DJ"], ["DJ", "!!!"], ["DJ"]);
    expect(invalido).toMatchObject({ ok: false, contagem: { recebidos: 2, unicos: 2, invalidos: 1, inativos: 0, acimaDoLimite: 0 } });

    const inativo = prepararFuncoesDoTipo(["DJ"], ["DJ", "PALCO"], ["DJ", "STAFF"]);
    expect(inativo).toMatchObject({ ok: false, contagem: { invalidos: 0, inativos: 1, acimaDoLimite: 0 } });

    const lixo = prepararFuncoesDoTipo(["DJ"], ["!!!", "", "  "], ["DJ"]);
    expect(lixo).toMatchObject({ ok: false, contagem: { recebidos: 3, unicos: 2, invalidos: 2, inativos: 0 } });

    const muitos = Array.from({ length: 81 }, (_, indice) => `F${String(indice).padStart(2, "0")}`);
    const acima = prepararFuncoesDoTipo([], muitos, muitos);
    expect(acima).toMatchObject({ ok: false, contagem: { recebidos: 81, unicos: 81, invalidos: 0, inativos: 0, acimaDoLimite: 1 } });
  });

  it("a trilha da recusa leva só contagens", () => {
    const registro = registroDaRecusa({ recebidos: 3, unicos: 2, invalidos: 2, inativos: 0, acimaDoLimite: 0 });
    expect(registro).toEqual({
      entidade: "TIPO_EVENTO",
      acao: ACAO_FUNCOES_DO_TIPO_RECUSADAS,
      dados: { recebidos: 3, unicos: 2, invalidos: 2, inativos: 0, acimaDoLimite: 0 },
    });
    expect(Object.keys(registro.dados).sort()).toEqual(["acimaDoLimite", "inativos", "invalidos", "recebidos", "unicos"]);
    expect(Object.values(registro.dados).every((valor) => typeof valor === "number")).toBe(true);
  });

  it("campo de Treinador escondido não apaga o valor gravado", () => {
    expect(vagasTreinadorGravadas(false, 8, null)).toBe(8);
    expect(vagasTreinadorGravadas(true, 8, 3)).toBe(3);
    expect(vagasTreinadorGravadas(true, 8, null)).toBeNull();
    expect(vagasTreinadorDaTela(false, 8, true, null)).toBe(8);
    expect(vagasTreinadorDaTela(true, 8, false, null)).toBe(8);
    expect(vagasTreinadorDaTela(true, 8, true, null)).toBeNull();
    expect(vagasTreinadorDaTela(true, 8, true, 4)).toBe(4);
    expect(vagasDeTreinador(0)).toBeNull();
    expect(vagasDeTreinador(500)).toBe(500);
  });

  it("auditoria guarda a lista anterior e a nova, na entidade que já existe", () => {
    const registro = registroDasFuncoesDoTipo(["DJ", "STAFF"], ["STAFF"]);
    expect(registro).toEqual({
      entidade: "TIPO_EVENTO",
      acao: ACAO_FUNCOES_DO_TIPO_ALTERADAS,
      dados: { antes: ["DJ", "STAFF"], depois: ["STAFF"] },
    });
    expect(registro.acao).toMatch(/^[A-Z_]{3,40}$/);
  });
});
