import { describe, expect, it } from "vitest";

import { contarApoioEscalado, calcularVagas, compilarRegraVagas, escaladosDe, formulaCitaEscalados, funcoesDoApoioEscalado, type ConvocacaoContavel } from "../vagas";

// A sugestão de STAFF é a fórmula atual menos as pessoas aceitas (status ACEITA) em DJ,
// fotógrafo, social media e palestrante. Sugerida e convidada não descontam. A mesma
// pessoa aceita em duas dessas funções conta uma vez (PR #60): o desconto responde
// quantas pessoas estão na escala final, não quantas vagas de apoio estão preenchidas.

const REGRA = {
  funcoes: [
    { funcao: "STAFF_LIDER", fixo: 4 },
    { funcao: "STAFF", formula: "2 * STAFF_LIDER" },
    { funcao: "DJ", fixo: 1 },
    { funcao: "FOTOGRAFO", fixo: 1 },
  ],
};

const pessoa = (pessoaId: string, funcao: string, status: ConvocacaoContavel["status"]): ConvocacaoContavel => ({
  pessoaId,
  funcao,
  status,
});

const staff = (convocacoes: readonly ConvocacaoContavel[]) =>
  calcularVagas(REGRA, {}, escaladosDe(convocacoes)).vagas.find((vaga) => vaga.funcao === "STAFF")?.quantidade;

describe("apoio já escalado na sugestão de Staff", () => {
  it("sem ninguém de apoio, a sugestão continua a fórmula atual", () => {
    expect(contarApoioEscalado([])).toBe(0);
    expect(staff([])).toBe(8);
  });

  it("desconta as pessoas distintas e não passa de zero", () => {
    const cinco = ["ana", "bia", "caio", "duda", "eli"].map((id) => pessoa(id, "DJ", "ACEITA"));
    expect(contarApoioEscalado(cinco)).toBe(5);
    expect(staff(cinco)).toBe(3);

    const nove = Array.from({ length: 9 }, (_, indice) => pessoa(`p${indice}`, "PALESTRANTE", "ACEITA"));
    expect(staff(nove)).toBe(0);
  });

  it("escolha provisória: a mesma pessoa aceita em duas funções conta uma vez, e só contarApoioEscalado define o número", () => {
    const convocacoes = [pessoa("ana", "DJ", "ACEITA"), pessoa("ana", "FOTOGRAFO", "ACEITA")];
    // Soma das funções seria 2. A escolha atual, fácil de trocar, é 1 pessoa distinta.
    expect(contarApoioEscalado(convocacoes)).toBe(1);
    expect(funcoesDoApoioEscalado(convocacoes)).toEqual(["DJ", "FOTOGRAFO"]);
    expect(escaladosDe(convocacoes).apoio).toBe(contarApoioEscalado(convocacoes));
    expect(staff(convocacoes)).toBe(7);
  });

  it("só ACEITA desconta; sugerida, convidada, recusada e cancelada não", () => {
    const convocacoes = [
      pessoa("ana", "DJ", "RECUSADA"),
      pessoa("bia", "FOTOGRAFO", "CANCELADA"),
      pessoa("caio", "SOCIAL_MEDIA", "SUGERIDA"),
      pessoa("duda", "PALESTRANTE", "CONVIDADA"),
      pessoa("eli", "STAFF", "ACEITA"),
    ];
    expect(contarApoioEscalado(convocacoes)).toBe(0);
    expect(funcoesDoApoioEscalado(convocacoes)).toEqual([]);
    expect(staff(convocacoes)).toBe(8);
  });

  it("fórmula que já cita escalados_ não desconta de novo", () => {
    const regra = {
      funcoes: [
        { funcao: "STAFF_LIDER", fixo: 4 },
        { funcao: "STAFF", formula: "2 * STAFF_LIDER - escalados_DJ" },
      ],
    };
    const escalados = escaladosDe([pessoa("ana", "DJ", "ACEITA"), pessoa("bia", "FOTOGRAFO", "ACEITA")]);
    expect(calcularVagas(regra, {}, escalados).vagas).toContainEqual({ funcao: "STAFF", quantidade: 7 });
  });

  it("Staff digitado e as outras funções não levam o desconto", () => {
    const regra = {
      funcoes: [
        { funcao: "STAFF", digitado: true },
        { funcao: "DJ", fixo: 1 },
      ],
    };
    expect(calcularVagas(regra, {}, escaladosDe([pessoa("ana", "DJ", "ACEITA")]))).toEqual({
      vagas: [{ funcao: "DJ", quantidade: 1 }],
      pendencias: [{ funcao: "STAFF", digitar: true }],
    });
  });

  it("sem o mapa, Staff fica pendente em vez de esconder zero", () => {
    const resultado = calcularVagas(REGRA, {});
    expect(resultado.vagas.map((vaga) => vaga.funcao)).not.toContain("STAFF");
    expect(resultado.pendencias).toContainEqual({ funcao: "STAFF", variavel: "escalados" });
    expect(formulaCitaEscalados("2 * STAFF_LIDER - escalados_DJ")).toBe(true);
    expect(formulaCitaEscalados("2 * STAFF_LIDER")).toBe(false);
  });

  it("o compilador aceita escalados_ e um código de função, e recusa o resto", () => {
    expect(() => compilarRegraVagas({ funcoes: [{ funcao: "STAFF", formula: "escalados_DJ + escalados_PALESTRANTE" }] })).not.toThrow();
    expect(() => compilarRegraVagas({ funcoes: [{ funcao: "STAFF", formula: "escalados_PALCO" }] })).not.toThrow();
    expect(() => compilarRegraVagas({ funcoes: [{ funcao: "STAFF", formula: "escalados_d" }] })).toThrow();
    expect(() => compilarRegraVagas({ funcoes: [{ funcao: "STAFF", formula: "escalados_" }] })).toThrow();
  });

  it("chave ausente na fórmula continua pendência", () => {
    const resultado = calcularVagas(
      { funcoes: [{ funcao: "STAFF", formula: "escalados_PALCO" }] },
      {},
      escaladosDe([]),
    );
    expect(resultado.pendencias).toEqual([{ funcao: "STAFF", variavel: "escalados_PALCO" }]);
  });
});
