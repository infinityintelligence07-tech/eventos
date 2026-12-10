import { describe, expect, it } from "vitest";

import { ATE_ANTES_DE_DE, janelaDaLista } from "../janela-da-lista";

const HOJE = "2026-12-10";

describe("janela da lista de Escalas", () => {
  it("sem datas, vale o período: 30 dias por padrão, 60 ou 90 se pedido", () => {
    expect(janelaDaLista({}, HOJE)).toEqual({ origem: "periodo", periodo: 30, datas: { de: null, ate: null }, de: "2026-12-10", ate: "2027-01-09", erro: null });
    expect(janelaDaLista({ periodo: "60" }, HOJE)).toMatchObject({ origem: "periodo", periodo: 60, ate: "2027-02-08" });
    expect(janelaDaLista({ periodo: "90" }, HOJE)).toMatchObject({ origem: "periodo", periodo: 90, ate: "2027-03-10" });
    expect(janelaDaLista({ periodo: "45" }, HOJE)).toMatchObject({ origem: "periodo", periodo: 30 });
  });

  it("só \"De\": tudo a partir daquele dia, sem fim", () => {
    expect(janelaDaLista({ de: "2027-01-01" }, HOJE)).toMatchObject({ origem: "datas", de: "2027-01-01", ate: null, erro: null });
  });

  it("só \"Até\": tudo até aquele dia, sem começo (nem hoje)", () => {
    expect(janelaDaLista({ ate: "2027-06-30" }, HOJE)).toMatchObject({ origem: "datas", de: null, ate: "2027-06-30", erro: null });
  });

  it("as duas: o intervalo com os dois dias, e pode ser um dia só", () => {
    expect(janelaDaLista({ de: "2027-01-01", ate: "2027-12-31" }, HOJE)).toMatchObject({ origem: "datas", de: "2027-01-01", ate: "2027-12-31", erro: null });
    expect(janelaDaLista({ de: "2027-03-05", ate: "2027-03-05" }, HOJE)).toMatchObject({ origem: "datas", de: "2027-03-05", ate: "2027-03-05", erro: null });
  });

  it("a data vale no lugar do período, que fica guardado", () => {
    expect(janelaDaLista({ periodo: "90", de: "2025-01-01" }, HOJE)).toMatchObject({ origem: "datas", periodo: 90, de: "2025-01-01", ate: null });
  });

  it("\"Até\" antes de \"De\": mensagem, e a lista fica no período", () => {
    expect(janelaDaLista({ periodo: "60", de: "2027-02-10", ate: "2027-02-09" }, HOJE)).toEqual({
      origem: "periodo",
      periodo: 60,
      datas: { de: "2027-02-10", ate: "2027-02-09" },
      de: "2026-12-10",
      ate: "2027-02-08",
      erro: ATE_ANTES_DE_DE,
    });
  });

  it("data que não existe, texto solto ou ano fora do calendário contam como não preenchida", () => {
    for (const ruim of ["2027-02-30", "abc", "10/01/2027", "0002-01-01", "2101-01-01", "", "2027-1-5"]) {
      expect(janelaDaLista({ de: ruim }, HOJE)).toMatchObject({ origem: "periodo", datas: { de: null, ate: null }, erro: null });
    }
    expect(janelaDaLista({ de: "nada", ate: "2027-06-30" }, HOJE)).toMatchObject({ origem: "datas", de: null, ate: "2027-06-30" });
    expect(janelaDaLista({ de: "2028-02-29" }, HOJE)).toMatchObject({ origem: "datas", de: "2028-02-29" });
  });
});
