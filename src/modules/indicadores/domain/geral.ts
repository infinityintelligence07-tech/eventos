import { diasEntre } from "./datas";
import { noPeriodo, type Periodo, periodoAnterior, periodoDoAno, periodoDoMes } from "./periodo";

// Dashboard · Geral (doc 08 §4.1): números do sistema num mês ou num ano. Puro: recebe as linhas do banco já lidas.
// Tudo é contado pelo dia em que o evento começa; evento cancelado ou apagado não entra (o repositório já tira).

/** Valores do CHECK evento_status_escala_check. */
export type StatusDaEscala = "SEM_ESCALA" | "RASCUNHO" | "AGUARDANDO_APROVACAO" | "DEVOLVIDA" | "APROVADA" | "COMUNICADA";

export type EventoDosIndicadores = {
  id: string;
  codigo: string | null;
  nome: string;
  dataInicio: string;
  dataFim: string;
  poloCodigo: string | null;
  poloNome: string | null;
  tipoSigla: string | null;
  statusEscala: StatusDaEscala;
  /** Soma das vagas das funções da escala. */
  vagas: number;
  /** Convocações que ocupam vaga (SUGERIDA, CONVIDADA, ACEITA). */
  preenchidas: number;
  /** Pessoas diferentes na escala do evento. */
  pessoas: number;
  /** Solicitações de custo aprovadas na auditoria. */
  custosDoStaffCentavos: number;
};

/** Pedido feito à agência (voo ou hospedagem). Valores dos CHECKs de pedido_sdc. */
export type PedidoDosIndicadores = {
  eventoId: string;
  tipo: "VOO" | "HOSPEDAGEM";
  situacao: "PEDIDO" | "EMITIDO" | "ALTERADO" | "CANCELADO";
  valorCentavos: number | null;
  dataSolicitacao: string;
};

export type CustosPorOrigem = { staffCentavos: number; voosCentavos: number; hospedagemCentavos: number; totalCentavos: number };

export type CustoDoEvento = CustosPorOrigem & {
  id: string;
  codigo: string | null;
  nome: string;
  dataInicio: string;
  dataFim: string;
  poloNome: string | null;
  pessoas: number;
};

export type CustoDoMes = CustosPorOrigem & { mes: number };

export type IndicadoresDoPolo = { codigo: string | null; nome: string; eventos: number; escalasFeitas: number; custoCentavos: number; custoPorEventoCentavos: number | null };

export type EscalasDoPeriodo = { feitas: number; aguardando: number; emMontagem: number; semEscala: number; vagas: number; preenchidas: number };

export type VoosDoPeriodo = {
  pedidos: number;
  comprados: number;
  aguardando: number;
  cancelados: number;
  /** Média de dias entre o pedido e o começo do evento (pedidos não cancelados). Nulo sem pedido. */
  antecedenciaMediaDias: number | null;
  /** Pedidos feitos com menos antecedência do que o prazo. */
  depoisDoPrazo: number;
  prazoDias: number;
  /** Média das passagens compradas com valor informado. */
  valorMedioCentavos: number | null;
  gastoCentavos: number;
};

export type Comparacao = { atual: number; anterior: number; rotuloDoAnterior: string };

export type IndicadoresGerais = {
  periodo: Periodo;
  eventos: number;
  escalas: EscalasDoPeriodo;
  voos: VoosDoPeriodo;
  custos: CustosPorOrigem & { porEventoCentavos: number | null };
  /** Pessoas diferentes escaladas no período e a soma de pessoa × evento. */
  pessoas: number;
  participacoes: number;
  comparacoes: { escalasFeitas: Comparacao; voosPedidos: Comparacao; custoCentavos: Comparacao; pessoas: Comparacao };
  /** Os 12 meses do ano do período. */
  custosDoAno: { ano: number; meses: CustoDoMes[]; totalCentavos: number; mediaPorMesCentavos: number | null };
  /** Eventos do período, o de maior custo primeiro. */
  custoPorEvento: CustoDoEvento[];
  porPolo: IndicadoresDoPolo[];
};

export function escalaFeita(status: StatusDaEscala): boolean {
  return status === "APROVADA" || status === "COMUNICADA";
}

/** Compra registrada pela agência com valor: é o que conta como gasto. */
function gasto(pedido: PedidoDosIndicadores): number {
  return pedido.situacao === "EMITIDO" && pedido.valorCentavos !== null ? pedido.valorCentavos : 0;
}

function somarCustos(eventos: EventoDosIndicadores[], pedidosPorEvento: Map<string, PedidoDosIndicadores[]>): CustosPorOrigem {
  let staffCentavos = 0;
  let voosCentavos = 0;
  let hospedagemCentavos = 0;
  for (const evento of eventos) {
    staffCentavos += evento.custosDoStaffCentavos;
    for (const pedido of pedidosPorEvento.get(evento.id) ?? []) {
      if (pedido.tipo === "VOO") voosCentavos += gasto(pedido);
      else hospedagemCentavos += gasto(pedido);
    }
  }
  return { staffCentavos, voosCentavos, hospedagemCentavos, totalCentavos: staffCentavos + voosCentavos + hospedagemCentavos };
}

function escalasDe(eventos: EventoDosIndicadores[]): EscalasDoPeriodo {
  const escalas: EscalasDoPeriodo = { feitas: 0, aguardando: 0, emMontagem: 0, semEscala: 0, vagas: 0, preenchidas: 0 };
  for (const evento of eventos) {
    escalas.vagas += evento.vagas;
    escalas.preenchidas += Math.min(evento.preenchidas, evento.vagas);
    switch (evento.statusEscala) {
      case "APROVADA":
      case "COMUNICADA":
        escalas.feitas += 1;
        break;
      case "AGUARDANDO_APROVACAO":
        escalas.aguardando += 1;
        break;
      case "RASCUNHO":
      case "DEVOLVIDA":
        escalas.emMontagem += 1;
        break;
      case "SEM_ESCALA":
        escalas.semEscala += 1;
        break;
      default: {
        const desconhecido: never = evento.statusEscala;
        throw new Error(`status de escala desconhecido: ${String(desconhecido)}`);
      }
    }
  }
  return escalas;
}

function voosDe(eventos: EventoDosIndicadores[], pedidosPorEvento: Map<string, PedidoDosIndicadores[]>, prazoDias: number): VoosDoPeriodo {
  const voos: VoosDoPeriodo = { pedidos: 0, comprados: 0, aguardando: 0, cancelados: 0, antecedenciaMediaDias: null, depoisDoPrazo: 0, prazoDias, valorMedioCentavos: null, gastoCentavos: 0 };
  let somaDaAntecedencia = 0;
  let comAntecedencia = 0;
  let comValor = 0;
  for (const evento of eventos) {
    for (const pedido of pedidosPorEvento.get(evento.id) ?? []) {
      if (pedido.tipo !== "VOO") continue;
      voos.pedidos += 1;
      if (pedido.situacao === "CANCELADO") {
        voos.cancelados += 1;
        continue;
      }
      if (pedido.situacao === "EMITIDO") voos.comprados += 1;
      else voos.aguardando += 1;
      const antecedencia = diasEntre(pedido.dataSolicitacao, evento.dataInicio);
      somaDaAntecedencia += antecedencia;
      comAntecedencia += 1;
      if (antecedencia < prazoDias) voos.depoisDoPrazo += 1;
      if (gasto(pedido) > 0) {
        voos.gastoCentavos += gasto(pedido);
        comValor += 1;
      }
    }
  }
  if (comAntecedencia > 0) voos.antecedenciaMediaDias = Math.round(somaDaAntecedencia / comAntecedencia);
  if (comValor > 0) voos.valorMedioCentavos = Math.round(voos.gastoCentavos / comValor);
  return voos;
}

function porPoloDe(eventos: EventoDosIndicadores[], pedidosPorEvento: Map<string, PedidoDosIndicadores[]>): IndicadoresDoPolo[] {
  const grupos = new Map<string, { codigo: string | null; nome: string; eventos: EventoDosIndicadores[] }>();
  for (const evento of eventos) {
    const chave = evento.poloCodigo ?? "";
    const grupo = grupos.get(chave) ?? { codigo: evento.poloCodigo, nome: evento.poloNome ?? "Sem polo", eventos: [] };
    grupo.eventos.push(evento);
    grupos.set(chave, grupo);
  }
  return [...grupos.values()]
    .map((grupo) => {
      const custoCentavos = somarCustos(grupo.eventos, pedidosPorEvento).totalCentavos;
      return {
        codigo: grupo.codigo,
        nome: grupo.nome,
        eventos: grupo.eventos.length,
        escalasFeitas: grupo.eventos.filter((evento) => escalaFeita(evento.statusEscala)).length,
        custoCentavos,
        custoPorEventoCentavos: grupo.eventos.length > 0 ? Math.round(custoCentavos / grupo.eventos.length) : null,
      };
    })
    .sort((a, b) => b.eventos - a.eventos || b.custoCentavos - a.custoCentavos || a.nome.localeCompare(b.nome, "pt-BR"));
}

/**
 * Intervalo que o fluxo precisa ler para montar a tela: o período, o período anterior (comparação) e o ano inteiro
 * do período (gráfico dos 12 meses).
 */
export function intervaloParaLer(periodo: Periodo): { de: string; ate: string } {
  const anterior = periodoAnterior(periodo);
  const ano = periodoDoAno(periodo.ano);
  return { de: anterior.de < ano.de ? anterior.de : ano.de, ate: ano.ate > periodo.ate ? ano.ate : periodo.ate };
}

export function montarIndicadoresGerais({
  periodo,
  eventos,
  pedidos,
  pessoas,
  pessoasNoAnterior,
  prazoDeVooDias,
  hoje,
}: {
  periodo: Periodo;
  /** Eventos do intervalo de `intervaloParaLer`. */
  eventos: EventoDosIndicadores[];
  pedidos: PedidoDosIndicadores[];
  /** Pessoas diferentes escaladas no período e no período anterior (contagem feita no banco). */
  pessoas: number;
  pessoasNoAnterior: number;
  /** Antecedência mínima do pedido de voo (o "atrasado" do aviso de voos). */
  prazoDeVooDias: number;
  hoje: string;
}): IndicadoresGerais {
  const pedidosPorEvento = new Map<string, PedidoDosIndicadores[]>();
  for (const pedido of pedidos) pedidosPorEvento.set(pedido.eventoId, [...(pedidosPorEvento.get(pedido.eventoId) ?? []), pedido]);

  const anterior = periodoAnterior(periodo);
  const doPeriodo = eventos.filter((evento) => noPeriodo(evento.dataInicio, periodo));
  const doAnterior = eventos.filter((evento) => noPeriodo(evento.dataInicio, anterior));

  const custos = somarCustos(doPeriodo, pedidosPorEvento);
  const escalas = escalasDe(doPeriodo);
  const voos = voosDe(doPeriodo, pedidosPorEvento, prazoDeVooDias);
  const voosAnteriores = voosDe(doAnterior, pedidosPorEvento, prazoDeVooDias);

  const meses: CustoDoMes[] = Array.from({ length: 12 }, (_, indice) => {
    const mes = periodoDoMes(periodo.ano, indice + 1);
    return { mes: indice + 1, ...somarCustos(eventos.filter((evento) => noPeriodo(evento.dataInicio, mes)), pedidosPorEvento) };
  });
  const totalDoAno = meses.reduce((soma, mes) => soma + mes.totalCentavos, 0);
  // A média considera só os meses que já começaram: num ano em andamento, os meses à frente não puxam a média.
  const mesesCorridos = meses.filter((mes) => periodoDoMes(periodo.ano, mes.mes).de <= hoje).length;

  const comparar = (atual: number, antes: number): Comparacao => ({ atual, anterior: antes, rotuloDoAnterior: anterior.rotuloCurto });

  return {
    periodo,
    eventos: doPeriodo.length,
    escalas,
    voos,
    custos: { ...custos, porEventoCentavos: doPeriodo.length > 0 ? Math.round(custos.totalCentavos / doPeriodo.length) : null },
    pessoas,
    participacoes: doPeriodo.reduce((soma, evento) => soma + evento.pessoas, 0),
    comparacoes: {
      escalasFeitas: comparar(escalas.feitas, escalasDe(doAnterior).feitas),
      voosPedidos: comparar(voos.pedidos, voosAnteriores.pedidos),
      custoCentavos: comparar(custos.totalCentavos, somarCustos(doAnterior, pedidosPorEvento).totalCentavos),
      pessoas: comparar(pessoas, pessoasNoAnterior),
    },
    custosDoAno: { ano: periodo.ano, meses, totalCentavos: totalDoAno, mediaPorMesCentavos: mesesCorridos > 0 ? Math.round(totalDoAno / mesesCorridos) : null },
    custoPorEvento: doPeriodo
      .map((evento): CustoDoEvento => ({
        id: evento.id,
        codigo: evento.codigo,
        nome: evento.nome,
        dataInicio: evento.dataInicio,
        dataFim: evento.dataFim,
        poloNome: evento.poloNome,
        pessoas: evento.pessoas,
        ...somarCustos([evento], pedidosPorEvento),
      }))
      .sort((a, b) => b.totalCentavos - a.totalCentavos || a.dataInicio.localeCompare(b.dataInicio) || (a.codigo ?? a.nome).localeCompare(b.codigo ?? b.nome, "pt-BR")),
    porPolo: porPoloDe(doPeriodo, pedidosPorEvento),
  };
}
