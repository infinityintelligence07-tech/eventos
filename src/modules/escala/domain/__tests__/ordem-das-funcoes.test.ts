import { describe, expect, it } from "vitest";

import { juntarFuncoes, ORDEM_DAS_FUNCOES, ordenarContagem, ordenarFuncoes, ordenarLinhasDaEscala } from "../ordem-das-funcoes";

const funcao = (codigo: string | null, nome: string) => ({ codigo, nome });

describe("ordem de exibição das funções", () => {
  it("põe a ordem de produto na frente, já com TREINADOR", () => {
    const embaralhadas = [
      funcao("STAFF", "Staff"),
      funcao("FOTOGRAFO", "Fotógrafo"),
      funcao("TREINADOR", "Treinador"),
      funcao("SOCIAL_MEDIA", "Social media"),
      funcao("LIDER_EVENTO", "Líder do evento"),
      funcao("LIDER", "Líder"),
      funcao("DJ", "DJ"),
      funcao("STAFF_LIDER", "Staff líder"),
      funcao("COORDENACAO", "Coordenação"),
      funcao("PALESTRANTE", "Palestrante"),
    ];

    expect(ordenarFuncoes(embaralhadas).map((item) => item.codigo)).toEqual([...ORDEM_DAS_FUNCOES]);
  });

  it("manda o que não está na constante para o fim, desempatando pelo nome em pt-BR e depois pelo código", () => {
    // "Apoio" viria antes de "Staff" no alfabeto; fica depois porque só Staff está na ordem de produto.
    const resultado = ordenarFuncoes([
      funcao("TUTOR", "Tutor"),
      funcao("ZZZ", "Apoio"),
      funcao("CAMARIM", "Staff camarim"),
      funcao("STAFF", "Staff"),
      funcao("BETA", "Apoio"),
    ]);

    expect(resultado.map((item) => item.codigo)).toEqual(["STAFF", "BETA", "ZZZ", "CAMARIM", "TUTOR"]);
  });

  it("não exige a linha TREINADOR: sem ela nada quebra e a função não é inventada", () => {
    const semTreinador = ordenarFuncoes([funcao("STAFF", "Staff"), funcao("DJ", "DJ"), funcao("CAMARIM", "Staff camarim")]);

    expect(semTreinador.map((item) => item.codigo)).toEqual(["DJ", "STAFF", "CAMARIM"]);
    expect(semTreinador.some((item) => item.codigo === "TREINADOR")).toBe(false);
  });

  it("o resto não separa maiúscula nem acento; o código desempata", () => {
    const resultado = ordenarFuncoes([
      funcao("TUTOR", "Tutor"),
      funcao("BETA", "audio"),
      funcao("ALFA", "Áudio"),
      funcao("STAFF", "Staff"),
    ]);

    expect(resultado.map((item) => item.codigo)).toEqual(["STAFF", "ALFA", "BETA", "TUTOR"]);
  });

  it("a copy recebe a lista já ordenada e quem chama junta no português", () => {
    const listar = (itens: string[]) => (itens.length <= 1 ? (itens[0] ?? "") : `${itens.slice(0, -1).join(", ")} e ${itens.at(-1)}`);
    expect(
      juntarFuncoes(
        [funcao("FOTOGRAFO", "Fotógrafo"), funcao("SOCIAL_MEDIA", "Social media"), funcao("STAFF", "Staff")],
        listar,
      ),
    ).toBe("Social media, Fotógrafo e Staff");
    expect(juntarFuncoes([funcao("STAFF", "Staff"), funcao("DJ", "DJ")], listar)).toBe("DJ e Staff");
    expect(juntarFuncoes([], listar)).toBeNull();
    expect(juntarFuncoes([funcao("STAFF", "Staff"), funcao("STAFF", "Staff")], listar)).toBe("Staff");
  });

  it("a aprovação não põe a função com mais gente na frente", () => {
    expect(
      ordenarContagem([
        { codigo: "STAFF", nome: "Staff", pessoas: 9 },
        { codigo: "DJ", nome: "DJ", pessoas: 1 },
        { codigo: "STAFF", nome: "Staff", pessoas: 3 },
        { codigo: "TUTOR", nome: "Tutor", pessoas: 8 },
        { codigo: "CAMARIM", nome: "Staff camarim", pessoas: 8 },
      ]),
    ).toEqual([
      { funcao: "DJ", pessoas: 1 },
      { funcao: "Staff", pessoas: 12 },
      { funcao: "Staff camarim", pessoas: 8 },
      { funcao: "Tutor", pessoas: 8 },
    ]);
  });

  it("as linhas da escala seguem a função e, na mesma função, o dia", () => {
    const linhas = ordenarLinhasDaEscala([
      { id: "b", funcao: "STAFF", nomeDaFuncao: "Staff", data: "2026-11-12" },
      { id: "a", funcao: "DJ", nomeDaFuncao: "DJ", data: "2026-11-13" },
      { id: "c", funcao: "STAFF", nomeDaFuncao: "Staff", data: "2026-11-11" },
    ]);

    expect(linhas.map((linha) => [linha.funcao, linha.data])).toEqual([
      ["DJ", "2026-11-13"],
      ["STAFF", "2026-11-11"],
      ["STAFF", "2026-11-12"],
    ]);
  });
});
