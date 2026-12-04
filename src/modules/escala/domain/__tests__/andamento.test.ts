import { describe, expect, it } from "vitest";

import { andamentoDoEvento, proximoPasso } from "../andamento";
import type { StatusEscala } from "../convite";
import { type LinhaDaMontagem, resumoDaMontagem } from "../montagem";

const REGRA = { funcoes: [{ funcao: "LIDER", formula: "ceil(expectativa_publico / 25)" }, { funcao: "PAI_MAE", formula: "ceil(pessoas_na_fila / 15)" }] };
const linha = (funcao: string, quantidade: number, confirmada: boolean, ativas: number): LinhaDaMontagem => ({
  id: funcao,
  funcao,
  nomeDaFuncao: funcao,
  data: "2026-11-12",
  quantidade,
  origem: "REGRA",
  confirmada,
  ativas,
});

describe("andamento do evento", () => {
  it("Confronto sem fila: vagas com pendência, escala começada, aprovação não enviada", () => {
    const resumo = resumoDaMontagem(REGRA, { expectativa_publico: 100 }, [linha("LIDER", 4, true, 2)], (codigo) => codigo);
    const etapas = andamentoDoEvento("RASCUNHO", resumo, null);
    expect(etapas.map((etapa) => [etapa.chave, etapa.situacao])).toEqual([
      ["vagas", "PENDENCIA"],
      ["escala", "EM_ANDAMENTO"],
      ["aprovacao", "NAO_COMECOU"],
      ["comunicacao", "NAO_COMECOU"],
      ["logistica", "NAO_COMECOU"],
      ["custos", "NAO_COMECOU"],
    ]);
    expect(etapas[1]!.detalhe).toBe("2 de 4 vagas");
  });

  it("com os ids, a etapa da escala separa vagas preenchidas de pessoas", () => {
    const lider = { ...linha("LIDER", 4, true, 2), pessoaIds: ["ana", "bia"] };
    const dj = { ...linha("DJ", 1, true, 1), id: "dj", funcao: "DJ", pessoaIds: ["ana"] };
    const resumo = resumoDaMontagem(REGRA, { expectativa_publico: 100 }, [lider, dj], (codigo) => codigo);
    expect(andamentoDoEvento("RASCUNHO", resumo, null)[1]!.detalhe).toBe("3 de 5 vagas · 2 pessoas");
  });

  it("sem pessoas, o andamento fica só nas vagas, sem a palavra preenchidas", () => {
    const vazia = { ...linha("LIDER", 3, true, 2), pessoaIds: [] as string[] };
    expect(andamentoDoEvento("RASCUNHO", resumoDaMontagem(REGRA, { expectativa_publico: 100 }, [vazia], (codigo) => codigo), null)[1]!.detalhe).toBe("2 de 3 vagas");
  });

  it("formata milhar nas vagas confirmadas e nas funções sem número", () => {
    const manual = (id: string, confirmada: boolean): LinhaDaMontagem => ({ ...linha("LIDER", 1, confirmada, 0), id, funcao: null, origem: "MANUAL" });
    const confirmadas = andamentoDoEvento("RASCUNHO", resumoDaMontagem({}, {}, [manual("a", true), { ...manual("b", true), quantidade: 1499 }], () => ""), null);
    expect(confirmadas[0]!.detalhe).toBe("1.500 vagas confirmadas");
    const semNumero = Array.from({ length: 1000 }, (_, indice) => manual(String(indice), false));
    expect(andamentoDoEvento("RASCUNHO", resumoDaMontagem({}, {}, semNumero, () => ""), null)[0]!.detalhe).toBe("1.000 funções sem número confirmado");
  });

  it("aprovada e completa", () => {
    const resumo = resumoDaMontagem(REGRA, { expectativa_publico: 100, pessoas_na_fila: 30 }, [linha("LIDER", 4, true, 4), linha("PAI_MAE", 2, true, 2)], (c) => c);
    const etapas = andamentoDoEvento("APROVADA", resumo, "05/11");
    expect(etapas.slice(0, 4).map((etapa) => etapa.situacao)).toEqual(["FEITA", "FEITA", "FEITA", "EM_ANDAMENTO"]);
    expect(etapas[2]!.detalhe).toBe("Aprovada em 05/11");
  });

  it.each<[StatusEscala, string]>([
    ["SEM_ESCALA", "Montar escala"],
    ["RASCUNHO", "Continuar escala"],
    ["DEVOLVIDA", "Continuar escala"],
    ["AGUARDANDO_APROVACAO", "Ver aprovação"],
    ["APROVADA", "Ir para Comunicação"],
    ["COMUNICADA", "Ver escala"],
  ])("próximo passo em %s: %s", (status, rotulo) => {
    expect(proximoPasso(status).rotulo).toBe(rotulo);
  });
});
