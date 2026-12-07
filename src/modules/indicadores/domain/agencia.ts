import { diasEntre } from "./datas";

// Dashboard · Agência (doc 08 §4.5): os pedidos de voo e de hospedagem. Sem período na URL, são os dos eventos que ainda
// vão acontecer (o repositório corta pelo fim). Com período, a mesma lista já vem cortada pela data de referência;
// esta função repete a regra em memória, para o caso de uso não depender só do SQL. O prazo da agência ainda não foi
// definido: a tela mostra há quanto tempo cada pedido está aberto, sem marcar atraso.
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

/**
 * Qual data o período corta. A dashboard da agência usa `dataInicio` (dia em que o evento começa, em São Paulo).
 * Custos e Voos usarão `dataSolicitacao` (dia do pedido). O nome não vem da URL: quem chama escolhe.
 */
export const CAMPOS_DE_REFERENCIA_DA_AGENCIA = ["dataInicio", "dataSolicitacao"] as const;
export type CampoDeReferenciaDaAgencia = (typeof CAMPOS_DE_REFERENCIA_DA_AGENCIA)[number];

export function dataDeReferenciaDoPedido(pedido: PedidoDaAgencia, campo: CampoDeReferenciaDaAgencia): string {
  switch (campo) {
    case "dataInicio":
      return pedido.evento.dataInicio;
    case "dataSolicitacao":
      return pedido.dataSolicitacao;
    default: {
      const desconhecido: never = campo;
      throw new Error(`campo de referência desconhecido: ${String(desconhecido)}`);
    }
  }
}

/**
 * `intervalo` nulo devolve a lista como chegou (na agência, o SQL já deixou só os eventos que ainda não terminaram).
 * Com intervalo, os dois limites entram. A ordem não muda.
 */
export function filtrarPedidosDaAgencia(
  pedidos: readonly PedidoDaAgencia[],
  intervalo: { inicio: string; fim: string } | null,
  campo: CampoDeReferenciaDaAgencia,
): PedidoDaAgencia[] {
  if (!intervalo) return [...pedidos];
  return pedidos.filter((pedido) => {
    const dia = dataDeReferenciaDoPedido(pedido, campo);
    return dia >= intervalo.inicio && dia <= intervalo.fim;
  });
}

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
