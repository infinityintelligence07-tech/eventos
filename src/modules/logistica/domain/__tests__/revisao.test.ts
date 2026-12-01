import { describe, expect, it } from "vitest";

import { compraSuspensa, detalheDaDataAlterada, explicacaoDaRevisao, MOTIVOS_DE_REVISAO, rotuloDaRevisao } from "../revisao";

describe("revisão de pedidos à agência", () => {
  it("todo motivo tem rótulo e explicação", () => {
    expect(MOTIVOS_DE_REVISAO.map(rotuloDaRevisao)).toEqual(["Saiu da escala", "Deixou de ir de avião", "A data do evento mudou", "Evento cancelado"]);
    for (const motivo of MOTIVOS_DE_REVISAO) {
      expect(explicacaoDaRevisao(motivo, true)).not.toBe("");
      expect(explicacaoDaRevisao(motivo, false)).not.toBe("");
    }
  });

  it("a explicação muda quando a agência já comprou", () => {
    expect(explicacaoDaRevisao("DATA_DO_EVENTO_MUDOU", false)).toBe("A agência ainda não comprou.");
    expect(explicacaoDaRevisao("DATA_DO_EVENTO_MUDOU", true)).toBe("O que foi comprado é para o período antigo.");
    expect(explicacaoDaRevisao("EVENTO_CANCELADO", true)).toBe("Cancelar aqui não cancela com a companhia aérea nem com o hotel.");
    expect(explicacaoDaRevisao("EVENTO_CANCELADO", false)).toBe("A compra fica suspensa até o time decidir.");
  });

  it("só o evento cancelado suspende a compra da agência", () => {
    expect(MOTIVOS_DE_REVISAO.filter(compraSuspensa)).toEqual(["EVENTO_CANCELADO"]);
    expect(compraSuspensa(null)).toBe(false);
    expect(compraSuspensa(undefined)).toBe(false);
  });

  it("descreve a data antiga e a nova", () => {
    expect(detalheDaDataAlterada({ inicio: "2027-01-07", fim: "2027-01-09" }, { inicio: "2027-01-14", fim: "2027-01-16" })).toBe("Era de 07/01 a 09/01, agora é de 14/01 a 16/01.");
    expect(detalheDaDataAlterada({ inicio: "2027-01-07", fim: "2027-01-07" }, { inicio: "2027-01-08", fim: "2027-01-08" })).toBe("Era em 07/01, agora é em 08/01.");
  });
});
