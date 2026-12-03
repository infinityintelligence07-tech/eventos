import type { PreferenciaDeHorario } from "./pedido";

// Voo previsto (docs/07 §4.11): o voo que quem monta preenche para quem vai de avião, antes de enviar a trilha com voo.
// Não é pedido: a agência não vê. Ao aprovar a trilha, cada voo previsto de quem não tem pedido vira um pedido.

export type VooPrevisto = {
  origemCidade: string;
  destinoCidade: string;
  /** AAAA-MM-DD. */
  dataIda: string;
  /** Nulo = só a ida. */
  dataVolta: string | null;
  preferenciaIda: PreferenciaDeHorario | null;
  preferenciaVolta: PreferenciaDeHorario | null;
  observacao: string | null;
};

const UM_DIA_MS = 24 * 60 * 60 * 1000;
const vespera = (dia: string) => new Date(Date.parse(`${dia}T00:00:00Z`) - UM_DIA_MS).toISOString().slice(0, 10);

/**
 * O que o formulário sugere: sai da cidade do cadastro da pessoa, chega na cidade do evento, ida na véspera e volta no
 * último dia. É só sugestão: quem monta confere e ajusta, e a líder aprova vendo as datas.
 */
export function vooSugerido({ cidadeDaPessoa, cidadeDoEvento, dataInicio, dataFim }: { cidadeDaPessoa: string | null; cidadeDoEvento: string | null; dataInicio: string; dataFim: string }): {
  origemCidade: string;
  destinoCidade: string;
  dataIda: string;
  dataVolta: string;
} {
  return { origemCidade: cidadeDaPessoa ?? "", destinoCidade: cidadeDoEvento ?? "", dataIda: vespera(dataInicio), dataVolta: dataFim };
}

/** Os trechos do pedido que nasce do voo previsto: a ida e, se houver, a volta pelo caminho inverso. */
export function trechosDoVooPrevisto(voo: VooPrevisto) {
  const ida = { sentido: "IDA" as const, origemCidade: voo.origemCidade, destinoCidade: voo.destinoCidade, dataDesejada: voo.dataIda, preferenciaHorario: voo.preferenciaIda ?? undefined };
  if (!voo.dataVolta) return [ida];
  return [ida, { sentido: "VOLTA" as const, origemCidade: voo.destinoCidade, destinoCidade: voo.origemCidade, dataDesejada: voo.dataVolta, preferenciaHorario: voo.preferenciaVolta ?? undefined }];
}

/** O voo de quem vai de avião, para a tela e para as conferências do envio. */
export type SituacaoDoVooDaPessoa = "SEM_DADOS" | "PREVISTO" | "PEDIDO" | "EMITIDO";

export type VooDaPessoa = {
  pessoaId: string;
  /** Pedidos de voo que não foram cancelados, com o que a agência disse sobre cada um (nulo = nada). */
  pedidos: { referencia: string; situacao: "PEDIDO" | "EMITIDO" | "ALTERADO"; andamento?: AndamentoDoPedido | null; andamentoMotivo?: string | null }[];
  previsto: VooPrevisto | null;
};

/**
 * Com pedido, vale o pedido (emitido só quando todos os pedidos da pessoa estão emitidos); sem pedido, o voo previsto;
 * sem nenhum dos dois, faltam os dados do voo.
 */
export function situacaoDoVooDaPessoa(voo: Pick<VooDaPessoa, "pedidos" | "previsto">): SituacaoDoVooDaPessoa {
  if (voo.pedidos.length > 0) return voo.pedidos.every((pedido) => pedido.situacao === "EMITIDO") ? "EMITIDO" : "PEDIDO";
  return voo.previsto ? "PREVISTO" : "SEM_DADOS";
}

/** A trilha com voo só é enviada com o voo de todo mundo preenchido (previsto ou já pedido). */
export function semDadosDeVoo<T extends Pick<VooDaPessoa, "pedidos" | "previsto">>(voos: readonly T[]): T[] {
  return voos.filter((voo) => situacaoDoVooDaPessoa(voo) === "SEM_DADOS");
}

// ---------------------------------------------------------------------------------------------------------------------
// Logística concluída (docs/07 §4.11): todo mundo de avião com voo emitido e, se alguém precisa de hotel, a reserva
// registrada pela agência. Junto com as trilhas aprovadas, é o "escala e logística concluídas" do evento.

export type LogisticaDoEvento = {
  voos: { deAviao: number; emitidos: number };
  /** `naoSeAplica`: ninguém precisa de hotel ou o evento está marcado como sem hospedagem. */
  hotel: { precisam: number; comReserva: number; naoSeAplica: boolean };
};

export function logisticaConcluida(logistica: LogisticaDoEvento): { voos: boolean; hotel: boolean; concluida: boolean } {
  const voos = logistica.voos.emitidos >= logistica.voos.deAviao;
  const hotel = logistica.hotel.naoSeAplica || logistica.hotel.comReserva >= logistica.hotel.precisam;
  return { voos, hotel, concluida: voos && hotel };
}

// ---------------------------------------------------------------------------------------------------------------------
// Andamento do pedido na agência: enquanto o pedido espera a compra, ela pode dizer que está cuidando ou que travou.

export type AndamentoDoPedido = "EM_ANDAMENTO" | "IMPEDIDO";

export function rotuloDoAndamento(andamento: AndamentoDoPedido): string {
  return andamento === "EM_ANDAMENTO" ? "Em andamento na agência" : "Com impedimento";
}
