import { describe, expect, it } from "vitest";

import { informarAndamentoSchema, salvarVooPrevistoSchema } from "../schemas";
import { logisticaConcluida, rotuloDoAndamento, semDadosDeVoo, situacaoDoVooDaPessoa, trechosDoVooPrevisto, type VooPrevisto, vooSugerido } from "../voo-previsto";

const voo: VooPrevisto = { origemCidade: "Manaus (AM)", destinoCidade: "Porto Alegre (RS)", dataIda: "2027-03-07", dataVolta: "2027-03-11", preferenciaIda: "MANHA", preferenciaVolta: null, observacao: null };
const ID = "01a22e1c-84fd-7dd5-829d-04b7d544b9af";

describe("voo previsto", () => {
  it("sugestão: sai da cidade do cadastro, chega na do evento, ida na véspera e volta no último dia", () => {
    expect(vooSugerido({ cidadeDaPessoa: "Manaus (AM)", cidadeDoEvento: "Porto Alegre (RS)", dataInicio: "2027-03-08", dataFim: "2027-03-11" })).toEqual({
      origemCidade: "Manaus (AM)",
      destinoCidade: "Porto Alegre (RS)",
      dataIda: "2027-03-07",
      dataVolta: "2027-03-11",
    });
    // Sem cidade no cadastro, o campo fica vazio para quem monta preencher; a véspera atravessa o mês.
    expect(vooSugerido({ cidadeDaPessoa: null, cidadeDoEvento: null, dataInicio: "2027-03-01", dataFim: "2027-03-03" })).toMatchObject({ origemCidade: "", destinoCidade: "", dataIda: "2027-02-28" });
  });

  it("vira pedido com ida e volta pelo caminho inverso; sem data de volta, só a ida", () => {
    expect(trechosDoVooPrevisto(voo)).toEqual([
      { sentido: "IDA", origemCidade: "Manaus (AM)", destinoCidade: "Porto Alegre (RS)", dataDesejada: "2027-03-07", preferenciaHorario: "MANHA" },
      { sentido: "VOLTA", origemCidade: "Porto Alegre (RS)", destinoCidade: "Manaus (AM)", dataDesejada: "2027-03-11", preferenciaHorario: undefined },
    ]);
    expect(trechosDoVooPrevisto({ ...voo, dataVolta: null }).map((trecho) => trecho.sentido)).toEqual(["IDA"]);
  });

  it("formulário: cidades diferentes, volta nunca antes da ida, campos vazios viram ausentes", () => {
    const base = { eventoId: ID, pessoaId: ID, origemCidade: " Manaus  (AM) ", destinoCidade: "Porto Alegre (RS)", dataIda: "2027-03-07", dataVolta: "", preferenciaIda: "", preferenciaVolta: "NOITE", observacao: "" };
    expect(salvarVooPrevistoSchema.parse(base)).toMatchObject({ origemCidade: "Manaus (AM)", dataVolta: undefined, preferenciaIda: undefined, preferenciaVolta: "NOITE", observacao: undefined });
    expect(salvarVooPrevistoSchema.safeParse({ ...base, destinoCidade: "manaus (am)" }).success).toBe(false);
    expect(salvarVooPrevistoSchema.safeParse({ ...base, dataVolta: "2027-03-06" }).success).toBe(false);
    expect(salvarVooPrevistoSchema.safeParse({ ...base, origemCidade: "veja https://exemplo.test" }).success).toBe(false);
  });
});

describe("o voo de quem vai de avião", () => {
  it("com pedido vale o pedido; emitido só com todos emitidos; sem pedido, o previsto; sem nada, faltam os dados", () => {
    expect(situacaoDoVooDaPessoa({ pedidos: [], previsto: null })).toBe("SEM_DADOS");
    expect(situacaoDoVooDaPessoa({ pedidos: [], previsto: voo })).toBe("PREVISTO");
    expect(situacaoDoVooDaPessoa({ pedidos: [{ referencia: "SDC-000001", situacao: "PEDIDO" }], previsto: voo })).toBe("PEDIDO");
    expect(situacaoDoVooDaPessoa({ pedidos: [{ referencia: "SDC-000001", situacao: "EMITIDO" }, { referencia: "SDC-000002", situacao: "ALTERADO" }], previsto: null })).toBe("PEDIDO");
    expect(situacaoDoVooDaPessoa({ pedidos: [{ referencia: "SDC-000001", situacao: "EMITIDO" }], previsto: null })).toBe("EMITIDO");
  });

  it("a escala de avião só é enviada sem ninguém faltando dados", () => {
    const voos = [
      { pessoaId: "a", pedidos: [], previsto: voo },
      { pessoaId: "b", pedidos: [], previsto: null },
      { pessoaId: "c", pedidos: [{ referencia: "SDC-000003", situacao: "PEDIDO" as const }], previsto: null },
    ];
    expect(semDadosDeVoo(voos).map((item) => item.pessoaId)).toEqual(["b"]);
  });
});

describe("logística concluída", () => {
  const base = { voos: { deAviao: 3, emitidos: 3 }, hotel: { precisam: 5, comReserva: 5, naoSeAplica: false } };

  it("todo mundo de avião com voo emitido e todo mundo do hotel com reserva", () => {
    expect(logisticaConcluida(base)).toEqual({ voos: true, hotel: true, concluida: true });
    expect(logisticaConcluida({ ...base, voos: { deAviao: 3, emitidos: 2 } })).toEqual({ voos: false, hotel: true, concluida: false });
    expect(logisticaConcluida({ ...base, hotel: { precisam: 5, comReserva: 4, naoSeAplica: false } })).toEqual({ voos: true, hotel: false, concluida: false });
  });

  it("sem ninguém de avião e sem hotel não há o que esperar", () => {
    expect(logisticaConcluida({ voos: { deAviao: 0, emitidos: 0 }, hotel: { precisam: 0, comReserva: 0, naoSeAplica: true } }).concluida).toBe(true);
    // Evento marcado como sem hospedagem: o hotel não entra na conta, mesmo com gente na lista.
    expect(logisticaConcluida({ voos: { deAviao: 0, emitidos: 0 }, hotel: { precisam: 2, comReserva: 0, naoSeAplica: true } }).concluida).toBe(true);
  });
});

describe("andamento na agência", () => {
  it("impedimento pede o motivo; em andamento e limpar, não", () => {
    expect(informarAndamentoSchema.parse({ pedidoId: ID, andamento: "EM_ANDAMENTO" })).toEqual({ pedidoId: ID, andamento: "EM_ANDAMENTO" });
    expect(informarAndamentoSchema.parse({ pedidoId: ID, andamento: "IMPEDIDO", motivo: " Sem voo direto nesse dia. " })).toEqual({ pedidoId: ID, andamento: "IMPEDIDO", motivo: "Sem voo direto nesse dia." });
    expect(informarAndamentoSchema.safeParse({ pedidoId: ID, andamento: "IMPEDIDO" }).success).toBe(false);
    expect(informarAndamentoSchema.safeParse({ pedidoId: ID, andamento: "IMPEDIDO", motivo: "ok" }).success).toBe(false);
    expect(informarAndamentoSchema.parse({ pedidoId: ID, andamento: "NENHUM" })).toEqual({ pedidoId: ID, andamento: "NENHUM" });
    expect(informarAndamentoSchema.safeParse({ pedidoId: ID, andamento: "COMPRADO" }).success).toBe(false);
  });

  it("rótulos", () => {
    expect(rotuloDoAndamento("EM_ANDAMENTO")).toBe("Em andamento na agência");
    expect(rotuloDoAndamento("IMPEDIDO")).toBe("Com impedimento");
  });
});
