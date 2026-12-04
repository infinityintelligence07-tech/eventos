import { bancoParaLeitura } from "@/fluxos/_base";
import { carregarQuadroDasTrilhas } from "@/fluxos/escalas";
import {
  criarRepositorioTrilhas,
  type CumprimentoDosPrazos,
  cumprimentoDosPrazos,
  type EstadoDaTrilha,
  type EtapaRegistrada,
  etapasDoPeriodo,
  type EventoDoQuadro,
  eventoConcluido,
  gestaoDosEventos,
  type NumerosDoOperacional,
  numerosDoOperacional,
  type NumerosDoTatico,
  numerosDoTatico,
  type PendenciaDaTrilha,
  type RecorteDaGestao,
  RECORTES_DA_GESTAO,
  RECORTES_DO_OPERACIONAL,
  RECORTES_DO_TATICO,
  type TipoDaTrilha,
  type TrilhaDoQuadro,
  trilhasDoOperacional,
  trilhasDoTatico,
} from "@/modules/escala";
import {
  criarConsultaIndicadores,
  dataEmSaoPaulo,
  filtrarPedidosDaAgencia,
  type IndicadoresDaAgencia,
  type IntervaloDeDatas,
  montarIndicadoresDaAgencia,
  type OpcoesDosIndicadores,
  type PedidoEmAberto,
  pedidosEmAberto,
  type Periodo,
  periodoAnterior,
  periodoDoMes,
  type RecorteDaAgencia,
  RECORTES_DA_AGENCIA,
} from "@/modules/indicadores";

// Dashboard por perfil (docs/08 §4.3 a §4.6): Operacional, Tático e Agência, e o bloco de gestão da aba Geral.
// Operacional e Tático não têm período nos números de "agora": são as trilhas dos eventos que ainda vão acontecer.
// A Agência, sem período na URL, continua assim; com período, a mesma SELECT de pedidos corta pelo início do evento.
// Os do mês contam pela data em que a etapa foi feita (envio ou decisão), não pela data do evento. Só leitura.

export type FiltrosDosPrazos = { polo?: string | null; tipo?: string | null; trilha?: string | null; ver?: string | null };

type Opcoes = Pick<OpcoesDosIndicadores, "polos" | "tipos">;

type Recorte = { polo: string | null; tipo: string | null };

/** O mês de hoje e o anterior, para "Novembro: 88% · outubro: 75%". */
export type PrazosDoMes = {
  periodo: Periodo;
  cumprimento: CumprimentoDosPrazos;
  anterior: { periodo: Periodo; cumprimento: CumprimentoDosPrazos };
};

async function lerRecorte(pedido: FiltrosDosPrazos): Promise<{ recorte: Recorte; opcoes: Opcoes }> {
  const opcoes = await criarConsultaIndicadores(await bancoParaLeitura()).opcoes();
  return {
    recorte: {
      polo: opcoes.polos.some((opcao) => opcao.codigo === pedido.polo) ? pedido.polo! : null,
      tipo: opcoes.tipos.some((opcao) => opcao.sigla === pedido.tipo) ? pedido.tipo! : null,
    },
    // Masterclass não tem trilha: fica fora do filtro de tipo destas abas.
    opcoes: { polos: opcoes.polos, tipos: opcoes.tipos.filter((tipo) => tipo.sigla !== "MC") },
  };
}

const lerTrilha = (valor: string | null | undefined): TipoDaTrilha | null => (valor === "com" ? "COM_VOO" : valor === "sem" ? "SEM_VOO" : null);

function entre<T extends string>(valor: string | null | undefined, opcoes: readonly T[]): T | null {
  return opcoes.find((opcao) => opcao === valor) ?? null;
}

async function etapasDe(periodo: Periodo, recorte: Recorte, trilha: TipoDaTrilha | null): Promise<EtapaRegistrada[]> {
  const etapas = await criarRepositorioTrilhas(await bancoParaLeitura()).etapasFeitas({ de: periodo.de, ate: periodo.ate, poloCodigo: recorte.polo, tipoSigla: recorte.tipo });
  return trilha ? etapas.filter((etapa) => etapa.tipo === trilha) : etapas;
}

async function prazosDoMes(hoje: string, recorte: Recorte, trilha: TipoDaTrilha | null): Promise<{ mes: PrazosDoMes; etapas: EtapaRegistrada[] }> {
  const periodo = periodoDoMes(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)));
  const anterior = periodoAnterior(periodo);
  const [etapas, antes] = await Promise.all([etapasDe(periodo, recorte, trilha), etapasDe(anterior, recorte, trilha)]);
  return { mes: { periodo, cumprimento: cumprimentoDosPrazos(etapas), anterior: { periodo: anterior, cumprimento: cumprimentoDosPrazos(antes) } }, etapas };
}

/** As etapas do mês que formam um número, as com atraso primeiro e depois as mais recentes. */
function etapasDoNumero(etapas: readonly EtapaRegistrada[], acao: EtapaRegistrada["acao"]): EtapaRegistrada[] {
  return etapasDoPeriodo(etapas, acao).sort((a, b) => Number(a.noPrazo ?? true) - Number(b.noPrazo ?? true) || b.dia.localeCompare(a.dia));
}

// ---------------------------------------------------------------------------------------------------------------------

export const VISOES_DO_OPERACIONAL = [...RECORTES_DO_OPERACIONAL, "enviadas", "voltaram"] as const;
export type VisaoDoOperacional = (typeof VISOES_DO_OPERACIONAL)[number];

export type DashboardOperacional = {
  hoje: string;
  filtros: Recorte & { trilha: TipoDaTrilha | null };
  opcoes: Opcoes;
  numeros: NumerosDoOperacional;
  mes: PrazosDoMes;
  /** O número clicado; nulo = todas as trilhas que falta enviar. */
  ver: VisaoDoOperacional | null;
  /** Os registros por trás do número: trilhas (agora) ou etapas feitas (no mês). */
  trilhas: TrilhaDoQuadro[];
  etapas: EtapaRegistrada[];
};

export async function carregarDashboardOperacional(pedido: FiltrosDosPrazos, agora: Date): Promise<DashboardOperacional> {
  const { recorte, opcoes } = await lerRecorte(pedido);
  const trilha = lerTrilha(pedido.trilha);
  const quadro = await carregarQuadroDasTrilhas(agora, { poloCodigo: recorte.polo, tipoSigla: recorte.tipo });
  const trilhas = trilha ? quadro.trilhas.filter((item) => item.tipo === trilha) : quadro.trilhas;
  const { mes, etapas } = await prazosDoMes(quadro.hoje, recorte, trilha);
  const ver = entre(pedido.ver, VISOES_DO_OPERACIONAL);
  const doMes = ver === "enviadas" ? "ENVIADA_APROVACAO" : ver === "voltaram" ? "DEVOLVIDA" : null;
  return {
    hoje: quadro.hoje,
    filtros: { ...recorte, trilha },
    opcoes,
    numeros: numerosDoOperacional(trilhas),
    mes,
    ver,
    trilhas: doMes ? [] : trilhasDoOperacional(trilhas, entre(ver, RECORTES_DO_OPERACIONAL)),
    etapas: doMes ? etapasDoNumero(etapas, doMes) : [],
  };
}

// ---------------------------------------------------------------------------------------------------------------------

export const VISOES_DO_TATICO = [...RECORTES_DO_TATICO, "aprovadas", "nao-aprovadas"] as const;
export type VisaoDoTatico = (typeof VISOES_DO_TATICO)[number];

export type DashboardTatico = {
  hoje: string;
  filtros: Recorte & { trilha: TipoDaTrilha | null };
  opcoes: Opcoes;
  numeros: NumerosDoTatico;
  /** Faltando até este número de dias, a aprovação entra em atenção (Configurações). */
  diasDeAtencao: number;
  mes: PrazosDoMes;
  /** O número clicado; nulo = as que aguardam aprovação e, à parte, as em risco. */
  ver: VisaoDoTatico | null;
  /** Trilhas com a líder (todas, ou só as do número clicado). */
  aguardando: TrilhaDoQuadro[];
  /** Ainda não enviadas, com o prazo da líder acabando. */
  emRisco: TrilhaDoQuadro[];
  etapas: EtapaRegistrada[];
};

export async function carregarDashboardTatico(pedido: FiltrosDosPrazos, agora: Date): Promise<DashboardTatico> {
  const { recorte, opcoes } = await lerRecorte(pedido);
  const trilha = lerTrilha(pedido.trilha);
  const quadro = await carregarQuadroDasTrilhas(agora, { poloCodigo: recorte.polo, tipoSigla: recorte.tipo });
  const trilhas = trilha ? quadro.trilhas.filter((item) => item.tipo === trilha) : quadro.trilhas;
  const { mes, etapas } = await prazosDoMes(quadro.hoje, recorte, trilha);
  const ver = entre(pedido.ver, VISOES_DO_TATICO);
  const doMes = ver === "aprovadas" ? "APROVADA" : ver === "nao-aprovadas" ? "DEVOLVIDA" : null;
  const daLider = ver === "vencendo" || ver === "atrasadas" ? ver : "aguardando";
  return {
    hoje: quadro.hoje,
    filtros: { ...recorte, trilha },
    opcoes,
    numeros: numerosDoTatico(trilhas),
    diasDeAtencao: quadro.prazos.diasDeAtencao,
    mes,
    ver,
    aguardando: doMes || ver === "em-risco" ? [] : trilhasDoTatico(trilhas, daLider),
    emRisco: ver === null || ver === "em-risco" ? trilhasDoTatico(trilhas, "em-risco") : [],
    etapas: doMes ? etapasDoNumero(etapas, doMes) : [],
  };
}

// ---------------------------------------------------------------------------------------------------------------------

export type DashboardAgencia = {
  hoje: string;
  filtros: Recorte;
  opcoes: Opcoes;
  indicadores: IndicadoresDaAgencia;
  /** O número clicado; nulo = todos os pedidos pendentes. */
  ver: RecorteDaAgencia | null;
  /** O mais antigo primeiro. */
  pedidos: PedidoEmAberto[];
};

export type FiltrosDaAgencia = FiltrosDosPrazos & {
  /** Já validado na borda. Nulo = eventos que ainda não terminaram. */
  intervalo?: IntervaloDeDatas | null;
};

/** A dashboard da agência corta pelo início do evento. Custos e Voos passarão `dataSolicitacao` nas consultas deles. */
const CAMPO_DA_AGENCIA = "dataInicio" as const;

export async function carregarDashboardAgencia(pedido: FiltrosDaAgencia, agora: Date): Promise<DashboardAgencia> {
  const consulta = criarConsultaIndicadores(await bancoParaLeitura());
  // Duas ondas, as mesmas de antes: opções (polos, tipos e funções em paralelo) e, depois, uma SELECT de pedidos.
  // O polo precisa ser conferido antes da segunda, senão um código inválido esvaziaria a tela em vez de significar "todos".
  const opcoes = await consulta.opcoes();
  const recorte: Recorte = {
    polo: opcoes.polos.some((opcao) => opcao.codigo === pedido.polo) ? pedido.polo! : null,
    tipo: opcoes.tipos.some((opcao) => opcao.sigla === pedido.tipo) ? pedido.tipo! : null,
  };
  const hoje = dataEmSaoPaulo(agora);
  const intervalo = pedido.intervalo ?? null;
  const lidos = await consulta.pedidosDaAgencia({
    desde: hoje,
    poloCodigo: recorte.polo,
    tipoSigla: recorte.tipo,
    intervalo: intervalo ? { de: intervalo.de, ate: intervalo.ate, campo: CAMPO_DA_AGENCIA } : null,
  });
  const pedidos = filtrarPedidosDaAgencia(lidos, intervalo, CAMPO_DA_AGENCIA);
  const ver = entre(pedido.ver, RECORTES_DA_AGENCIA);
  return { hoje, filtros: recorte, opcoes: { polos: opcoes.polos, tipos: opcoes.tipos }, indicadores: montarIndicadoresDaAgencia(pedidos, hoje), ver, pedidos: pedidosEmAberto(pedidos, ver, hoje) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Bloco "Escalas e logística dos eventos" da aba Geral (§9.4 da especificação).

export type EventoDaGestao = Pick<EventoDoQuadro, "id" | "codigo" | "nome" | "dataInicio" | "dataFim" | "cidade"> & {
  trilhas: { tipo: TipoDaTrilha; estado: Exclude<EstadoDaTrilha, "NAO_SE_APLICA">; pendencia: PendenciaDaTrilha | null }[];
  voos: { deAviao: number; emitidos: number };
  /** `precisam` 0 = ninguém precisa de hotel (ou o evento está marcado como sem hospedagem). */
  hotel: { precisam: number; comReserva: number };
  pedidosAbertos: number;
  concluido: boolean;
};

export type GestaoDaDashboard = {
  /** Eventos que ainda vão acontecer (fora Masterclass e cancelados): o "de 27" dos concluídos. */
  eventos: number;
  numeros: Record<RecorteDaGestao, number>;
  /** Etapas feitas no período da aba, pela data em que foram feitas. */
  cumprimento: CumprimentoDosPrazos;
  ver: RecorteDaGestao | null;
  /** Os eventos do número clicado; vazio sem número escolhido. */
  lista: EventoDaGestao[];
};

export async function carregarGestaoDosEventos(pedido: { polo: string | null; tipo: string | null; ver?: string | null }, periodo: Periodo, agora: Date): Promise<GestaoDaDashboard> {
  const recorte = { polo: pedido.polo, tipo: pedido.tipo };
  const [quadro, etapas] = await Promise.all([carregarQuadroDasTrilhas(agora, { poloCodigo: recorte.polo, tipoSigla: recorte.tipo }), etapasDe(periodo, recorte, null)]);
  const gestao = gestaoDosEventos(quadro.eventos, quadro.trilhas);
  const ver = entre(pedido.ver, RECORTES_DA_GESTAO);
  const ids = new Set(ver ? gestao.porRecorte[ver] : []);
  return {
    eventos: gestao.eventos,
    numeros: { "escala-pendente": gestao.porRecorte["escala-pendente"].length, "escala-atrasada": gestao.porRecorte["escala-atrasada"].length, "logistica-pendente": gestao.porRecorte["logistica-pendente"].length, concluidos: gestao.porRecorte.concluidos.length },
    cumprimento: cumprimentoDosPrazos(etapas),
    ver,
    lista: quadro.eventos
      .filter((evento) => ids.has(evento.id))
      .map((evento) => ({
        id: evento.id,
        codigo: evento.codigo,
        nome: evento.nome,
        dataInicio: evento.dataInicio,
        dataFim: evento.dataFim,
        cidade: evento.cidade,
        trilhas: quadro.trilhas.filter((trilha) => trilha.evento.id === evento.id).map(({ tipo, estado, pendencia }) => ({ tipo, estado, pendencia })),
        voos: { deAviao: evento.pessoas.COM_VOO, emitidos: evento.voosEmitidos },
        hotel: evento.semHospedagem ? { precisam: 0, comReserva: 0 } : evento.hotel,
        pedidosAbertos: evento.pedidosAbertos,
        concluido: eventoConcluido(evento),
      })),
  };
}
