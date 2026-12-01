import { diasEntre } from "./datas";

// Dashboard · Agência (doc 08 §4.5): os pedidos de voo e de hospedagem dos eventos que ainda vão acontecer. O prazo da
// agência ainda não foi definido: a tela mostra há quanto tempo cada pedido está aberto, sem marcar atraso.
// Puro: recebe as linhas do banco já lidas.

export type PedidoDaAgencia = {
  id: string;
  referencia: string;
  tipo: "VOO" | "HOSPEDAGEM";
  /** O cancelado não chega aqui. */
  situacao: "PEDIDO" | "ALTERADO" | "EMITIDO";
  /** O que a agência disse do pedido enquanto ele espera: nada, está cuidando ou travou. */
  andamento: "EM_ANDAMENTO" | "IMPEDIDO" | null;
  andamentoMotivo: string | null;
  /** Dia (AAAA-MM-DD) em que o time pediu. */
  dataSolicitacao: string;
  /** Só no voo: o passageiro. */
  pessoaId: string | null;
  pessoaNome: string | null;
  /** Só na hospedagem: quem está nos quartos do pedido. */
  hospedes: string[];
  /** Só no voo. */
  trajeto: "IDA_E_VOLTA" | "IDA" | "VOLTA" | null;
  /** "Manaus (AM) → Porto Alegre (RS)". */
  rota: string | null;
  evento: { id: string; codigo: string | null; nome: string; dataInicio: string; dataFim: string };
};

export const RECORTES_DA_AGENCIA = ["voos", "hospedagens", "andamento", "impedimento"] as const;
export type RecorteDaAgencia = (typeof RECORTES_DA_AGENCIA)[number];

export type PedidoEmAberto = PedidoDaAgencia & { diasEmAberto: number };

/** Pendente: pedido (ou alterado depois da emissão) esperando a agência confirmar. */
export const pedidoPendente = (pedido: Pick<PedidoDaAgencia, "situacao">) => pedido.situacao === "PEDIDO" || pedido.situacao === "ALTERADO";

/** Os pedidos pendentes do número clicado (sem recorte, todos), o mais antigo primeiro. */
export function pedidosEmAberto(pedidos: readonly PedidoDaAgencia[], recorte: RecorteDaAgencia | null, hoje: string): PedidoEmAberto[] {
  const filtro: Record<RecorteDaAgencia, (pedido: PedidoDaAgencia) => boolean> = {
    voos: (pedido) => pedido.tipo === "VOO",
    hospedagens: (pedido) => pedido.tipo === "HOSPEDAGEM",
    andamento: (pedido) => pedido.andamento === "EM_ANDAMENTO",
    impedimento: (pedido) => pedido.andamento === "IMPEDIDO",
  };
  return pedidos
    .filter((pedido) => pedidoPendente(pedido) && (recorte === null || filtro[recorte](pedido)))
    .map((pedido) => ({ ...pedido, diasEmAberto: Math.max(0, diasEntre(pedido.dataSolicitacao, hoje)) }))
    .sort((a, b) => a.dataSolicitacao.localeCompare(b.dataSolicitacao) || a.referencia.localeCompare(b.referencia));
}

export type IndicadoresDaAgencia = {
  voos: { pendentes: number; emitidos: number };
  hospedagens: { pendentes: number; reservadas: number };
  emAndamento: number;
  comImpedimento: number;
  /** Pessoas diferentes com algum pedido pendente: quem tem voo e hotel conta uma vez. */
  pessoas: number;
  pedidosPendentes: number;
  /** Dias em aberto dos pedidos pendentes; nulos sem nenhum. */
  tempo: { mediaDias: number | null; maiorDias: number | null };
};

export function montarIndicadoresDaAgencia(pedidos: readonly PedidoDaAgencia[], hoje: string): IndicadoresDaAgencia {
  const pendentes = pedidosEmAberto(pedidos, null, hoje);
  const quantos = (tipo: PedidoDaAgencia["tipo"], lista: readonly PedidoDaAgencia[]) => lista.filter((pedido) => pedido.tipo === tipo).length;
  const emitidos = pedidos.filter((pedido) => pedido.situacao === "EMITIDO");
  const pessoas = new Set(pendentes.flatMap((pedido) => (pedido.pessoaId ? [pedido.pessoaId, ...pedido.hospedes] : pedido.hospedes)));
  const dias = pendentes.map((pedido) => pedido.diasEmAberto);
  return {
    voos: { pendentes: quantos("VOO", pendentes), emitidos: quantos("VOO", emitidos) },
    hospedagens: { pendentes: quantos("HOSPEDAGEM", pendentes), reservadas: quantos("HOSPEDAGEM", emitidos) },
    emAndamento: pendentes.filter((pedido) => pedido.andamento === "EM_ANDAMENTO").length,
    comImpedimento: pendentes.filter((pedido) => pedido.andamento === "IMPEDIDO").length,
    pessoas: pessoas.size,
    pedidosPendentes: pendentes.length,
    tempo: dias.length > 0 ? { mediaDias: Math.round(dias.reduce((soma, valor) => soma + valor, 0) / dias.length), maiorDias: Math.max(...dias) } : { mediaDias: null, maiorDias: null },
  };
}
