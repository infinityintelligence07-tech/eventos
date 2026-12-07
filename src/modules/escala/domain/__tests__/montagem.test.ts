import { describe, expect, it } from "vitest";

import { contarPessoas, dicaDaContagem, type LinhaDaMontagem, resumoDaBarra, resumoDaMontagem, textoDePessoas } from "../montagem";

const REGRA = {
  funcoes: [
    { funcao: "LIDER", formula: "ceil(expectativa_publico / 25)" },
    { funcao: "PAI_MAE", formula: "ceil(pessoas_na_fila / 15)" },
    { funcao: "STAFF", digitado: true },
    { funcao: "DJ", fixo: 1 },
  ],
};
const nome = (codigo: string) => ({ LIDER: "Líder", PAI_MAE: "Pai / mãe", STAFF: "Staff", DJ: "DJ" })[codigo] ?? codigo;

const linha = (id: string, funcao: string, quantidade: number, dados: Partial<LinhaDaMontagem> = {}): LinhaDaMontagem => ({
  id,
  funcao,
  nomeDaFuncao: nome(funcao),
  data: "2026-11-12",
  quantidade,
  origem: "REGRA",
  confirmada: false,
  ativas: 0,
  ...dados,
});

describe("resumo da montagem", () => {
  it("Confronto sem fila e com Staff digitado: sugere líder e DJ, pende pai/mãe e Staff, e não deixa enviar", () => {
    const resumo = resumoDaMontagem(REGRA, { expectativa_publico: 180, pessoas_na_fila: null }, [linha("a", "LIDER", 8), linha("b", "DJ", 1)], nome);
    expect(resumo.linhas.map((item) => [item.funcao, item.sugerido])).toEqual([
      ["LIDER", 8],
      ["DJ", 1],
    ]);
    expect(resumo.pendencias).toEqual([
      { funcao: "PAI_MAE", nomeDaFuncao: "Pai / mãe", motivo: "FALTA_FILA" },
      { funcao: "STAFF", nomeDaFuncao: "Staff", motivo: "DIGITAR" },
    ]);
    expect(resumo.envio.pode).toBe(false);
  });

  it("Staff digitado com linha confirmada: sem sugestão, conta nas vagas e libera o envio com vagas abertas", () => {
    const resumo = resumoDaMontagem(
      REGRA,
      { expectativa_publico: 180, pessoas_na_fila: 90 },
      [
        linha("a", "LIDER", 8, { confirmada: true, ativas: 8 }),
        linha("b", "PAI_MAE", 6, { confirmada: true, ativas: 2 }),
        linha("c", "STAFF", 12, { confirmada: true, ativas: 12 }),
        linha("d", "DJ", 1, { confirmada: true, ativas: 1 }),
      ],
      nome,
    );
    expect(resumo.linhas.find((item) => item.funcao === "STAFF")).toMatchObject({ sugerido: null, digitada: true });
    expect(resumo).toMatchObject({ vagas: 27, preenchidas: 23, vagasAbertas: 4, pendencias: [], sugestoesMudadas: [] });
    expect(resumo.envio).toEqual({ pode: true, vagasAbertas: 4 });
  });

  it("aponta a sugestão que mudou depois de confirmada; linha manual não tem sugestão", () => {
    const resumo = resumoDaMontagem(
      REGRA,
      { expectativa_publico: 200, pessoas_na_fila: 90 },
      [linha("a", "LIDER", 7, { confirmada: true }), linha("m", "LIDER", 2, { origem: "MANUAL", confirmada: true })],
      nome,
    );
    expect(resumo.sugestoesMudadas).toEqual([{ nomeDaFuncao: "Líder", sugerido: 8, confirmado: 7 }]);
    expect(resumo.linhas[1]!.sugerido).toBeNull();
  });

  it("pessoa em duas funções conta uma vez no total e preenche as duas vagas", () => {
    const resumo = resumoDaMontagem(
      REGRA,
      { expectativa_publico: 180, pessoas_na_fila: 90 },
      [
        linha("a", "LIDER", 2, { confirmada: true, ativas: 1, pessoaIds: ["ana"] }),
        linha("b", "DJ", 1, { confirmada: true, ativas: 1, pessoaIds: ["ana"] }),
        linha("c", "STAFF", 3, { confirmada: true, ativas: 1, pessoaIds: ["bia"] }),
      ],
      nome,
    );
    expect(contarPessoas(["ana", "ana", "bia"])).toBe(2);
    expect(resumo.linhas.map((item) => [item.funcao, Math.min(item.ativas, item.quantidade)])).toEqual([
      ["LIDER", 1],
      ["DJ", 1],
      ["STAFF", 1],
    ]);
    expect(resumo).toMatchObject({ vagas: 6, preenchidas: 3, pessoas: 2, vagasAbertas: 3 });
  });

  it("a barra omite 0 pessoas, formata milhar e só explica quando os números divergem", () => {
    expect(textoDePessoas(0)).toBeNull();
    expect(textoDePessoas(1)).toBe("1 pessoa");
    expect(textoDePessoas(1000)).toBe("1.000 pessoas");
    expect(resumoDaBarra({ preenchidas: 0, vagas: 4, pessoas: 0 }, 0)).toBe("0 de 4 vagas preenchidas");
    expect(resumoDaBarra({ preenchidas: 2, vagas: 4, pessoas: null }, 0)).toBe("2 de 4 vagas preenchidas");
    expect(resumoDaBarra({ preenchidas: 2, vagas: 3, pessoas: 2 }, 1)).toBe("2 de 3 vagas preenchidas · 2 pessoas · 1 função sem número confirmado");
    expect(resumoDaBarra({ preenchidas: 1234, vagas: 5678, pessoas: 1000 }, 0)).toBe("1.234 de 5.678 vagas preenchidas · 1.000 pessoas");
    expect(dicaDaContagem(2, 2)).toBeUndefined();
    expect(dicaDaContagem(null, 2)).toBeUndefined();
    expect(dicaDaContagem(1, 2)).toBe("Quem está em duas funções preenche as duas vagas e conta uma vez no total de pessoas.");
  });

  it("Staff sugerido desconta a mesma pessoa em duas funções de apoio e mantém o número confirmado", () => {
    const regra = {
      funcoes: [
        { funcao: "STAFF_LIDER", fixo: 4 },
        { funcao: "STAFF", formula: "2 * STAFF_LIDER" },
        { funcao: "DJ", fixo: 1 },
      ],
    };
    const resumo = resumoDaMontagem(
      regra,
      {},
      [
        linha("a", "STAFF_LIDER", 4, { confirmada: true, pessoaIds: [] }),
        linha("b", "STAFF", 8, { confirmada: true, pessoaIds: [] }),
        linha("c", "DJ", 1, { confirmada: true, ativas: 1, pessoaIds: ["ana"], aceitaIds: ["ana"] }),
        linha("d", "FOTOGRAFO", 1, { origem: "MANUAL", confirmada: true, ativas: 1, pessoaIds: ["ana", "bia"], aceitaIds: ["ana"] }),
        linha("e", "SOCIAL_MEDIA", 1, { confirmada: true, ativas: 1, pessoaIds: ["caio"], aceitaIds: [] }),
        linha("f", "PALESTRANTE", 1, { confirmada: true, ativas: 1, pessoaIds: ["duda"], aceitaIds: [] }),
      ],
      nome,
    );
    expect(resumo.linhas.find((item) => item.funcao === "STAFF")!.sugerido).toBe(7);
    expect(resumo.sugestoesMudadas).toEqual([{ nomeDaFuncao: "Staff", sugerido: 7, confirmado: 8 }]);
    expect(resumo.descontoDoStaff).toEqual({ pessoas: 1, funcoes: ["DJ", "FOTOGRAFO"] });
  });

  it("Staff sem mapa continua pendência da faixa mesmo com a linha já criada", () => {
    const resumo = resumoDaMontagem({ funcoes: [{ funcao: "STAFF", formula: "4" }] }, {}, [linha("a", "STAFF", 4)], nome);
    expect(resumo.linhas[0]!.sugerido).toBeNull();
    expect(resumo.linhas[0]!.quantidade).toBe(4);
    expect(resumo.pendencias).toEqual([{ funcao: "STAFF", nomeDaFuncao: "Staff", motivo: "FALTA_ESCALADOS" }]);
    expect(resumo.descontoDoStaff).toBeNull();
  });

  it("tipo sem regra e regra inválida", () => {
    expect(resumoDaMontagem({}, {}, [], nome)).toMatchObject({ semRegra: true, regraInvalida: null });
    const invalida = resumoDaMontagem({ funcoes: [{ funcao: "X" }] }, {}, [], nome);
    expect(invalida.semRegra).toBe(false);
    expect(invalida.regraInvalida?.length).toBeGreaterThan(0);
  });
});
