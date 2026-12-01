import { describe, expect, it } from "vitest";

import { montarIndicadoresDaAgencia, type PedidoDaAgencia, pedidosEmAberto } from "../agencia";

const HOJE = "2026-11-30";

const pedido = (referencia: string, extra: Partial<PedidoDaAgencia> = {}): PedidoDaAgencia => ({
  id: referencia,
  referencia,
  tipo: "VOO",
  situacao: "PEDIDO",
  andamento: null,
  andamentoMotivo: null,
  dataSolicitacao: HOJE,
  pessoaId: null,
  pessoaNome: null,
  hospedes: [],
  trajeto: "IDA_E_VOLTA",
  rota: null,
  evento: { id: "e1", codigo: "CONF_POA_62", nome: "Confronto", dataInicio: "2027-03-08", dataFim: "2027-03-11" },
  ...extra,
});

const PEDIDOS: PedidoDaAgencia[] = [
  pedido("SDC-000001", { pessoaId: "diego", dataSolicitacao: "2026-11-07", andamento: "IMPEDIDO", andamentoMotivo: "Sem voo direto." }),
  pedido("SDC-000002", { pessoaId: "marina", dataSolicitacao: "2026-11-14", andamento: "EM_ANDAMENTO" }),
  // A Marina tem dois voos pendentes e ainda está num quarto com reserva pendente: conta uma vez.
  pedido("SDC-000003", { pessoaId: "marina", dataSolicitacao: "2026-11-30", situacao: "ALTERADO" }),
  pedido("SDC-000004", { tipo: "HOSPEDAGEM", trajeto: null, hospedes: ["marina", "rui"], dataSolicitacao: "2026-11-20" }),
  pedido("SDC-000005", { pessoaId: "elisa", situacao: "EMITIDO", dataSolicitacao: "2026-11-01" }),
  pedido("SDC-000006", { tipo: "HOSPEDAGEM", trajeto: null, hospedes: ["elisa"], situacao: "EMITIDO", dataSolicitacao: "2026-11-01" }),
];

describe("indicadores da agência", () => {
  it("pendentes e confirmados por tipo, andamento, pessoas diferentes e tempo em aberto", () => {
    expect(montarIndicadoresDaAgencia(PEDIDOS, HOJE)).toEqual({
      voos: { pendentes: 3, emitidos: 1 },
      hospedagens: { pendentes: 1, reservadas: 1 },
      emAndamento: 1,
      comImpedimento: 1,
      // Diego, Marina e Rui: 3 pessoas em 4 pedidos.
      pessoas: 3,
      pedidosPendentes: 4,
      // 23, 16, 0 e 10 dias.
      tempo: { mediaDias: 12, maiorDias: 23 },
    });
  });

  it("a lista de cada número, o mais antigo primeiro; o emitido nunca entra", () => {
    expect(pedidosEmAberto(PEDIDOS, null, HOJE).map((item) => [item.referencia, item.diasEmAberto])).toEqual([
      ["SDC-000001", 23],
      ["SDC-000002", 16],
      ["SDC-000004", 10],
      ["SDC-000003", 0],
    ]);
    expect(pedidosEmAberto(PEDIDOS, "voos", HOJE).map((item) => item.referencia)).toEqual(["SDC-000001", "SDC-000002", "SDC-000003"]);
    expect(pedidosEmAberto(PEDIDOS, "hospedagens", HOJE).map((item) => item.referencia)).toEqual(["SDC-000004"]);
    expect(pedidosEmAberto(PEDIDOS, "impedimento", HOJE).map((item) => item.referencia)).toEqual(["SDC-000001"]);
    expect(pedidosEmAberto(PEDIDOS, "andamento", HOJE).map((item) => item.referencia)).toEqual(["SDC-000002"]);
  });

  it("sem pedido pendente não há tempo para mostrar", () => {
    expect(montarIndicadoresDaAgencia([], HOJE)).toMatchObject({ pessoas: 0, pedidosPendentes: 0, tempo: { mediaDias: null, maiorDias: null } });
  });
});
