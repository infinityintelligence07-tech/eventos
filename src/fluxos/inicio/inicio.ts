import { bancoParaLeitura, type LinhaDaFila } from "@/fluxos/_base";
import { resumoParaInicio as daComunicacao } from "@/fluxos/comunicacao";
import { resumoParaInicio as dosCustos } from "@/fluxos/custos";
import { resumoParaInicio as daDisponibilidade } from "@/fluxos/disponibilidade";
import { resumoParaInicio as dasEscalas } from "@/fluxos/escalas";
import { resumoParaInicio as dosEventos } from "@/fluxos/eventos";
import { resumoParaInicio as daLogistica } from "@/fluxos/logistica";
import { logger } from "@/core/logging";
import { criarConsultaDaEscala, type EventoDaLista } from "@/modules/escala";
import {
  criarRepositorioCalendario,
  dataEmSaoPaulo,
  ehMasterclass,
  type SituacaoNoCalendario,
  situacaoNoCalendario,
  somarDias,
  type StatusEvento,
} from "@/modules/eventos";

// Início (docs/07 §6.9 e §7.3): junta os resumoParaInicio(agora) de cada aba. Cada fluxo declara o próprio
// ItemDoInicio; aqui vale a compatibilidade estrutural com o tipo central abaixo.
// Painel de controle (doc 08 §4): as linhas `fila` de cada item viram uma fila única, agrupada por prazo.

export type ItemDoInicio = {
  chave: string;
  titulo: string;
  /** Explicação montada pela origem (ex.: os dias configurados do aviso de voos); sem ela vale a microcopy da tela. */
  explicacao?: string;
  quantidade: number;
  href: string;
  exemplos: { rotulo: string; detalhe?: string; href: string }[];
  /** Só alimenta um número do topo; não entra na fila nem no "Em dia". */
  semCartao?: boolean;
  /** Os exemplos já são a lista inteira (as situações, com os totais). */
  listaCompleta?: boolean;
  /**
   * Linhas da fila "Precisa de ação". Lista vazia = o item não tem linha própria (está contado em outro item ou é
   * mostrado de outro jeito); sem o campo, um item com pendência vira uma linha genérica.
   */
  fila?: LinhaDaFila[];
  /** Dia (AAAA-MM-DD) de cada pendência que não vira linha da fila (Masterclasses por semana). */
  datas?: string[];
};

export type OrigemDoInicio = "escalas" | "eventos" | "comunicacao" | "logistica" | "custos" | "disponibilidade";

export type ResumoDaOrigem = { origem: OrigemDoInicio; nome: string } & ({ ok: true; itens: ItemDoInicio[] } | { ok: false });

export type TomDoNumero = "sucesso" | "neutro" | "atencao" | "perigo";

export type NumeroDoInicio = {
  chave: "escalas" | "aprovacao" | "copys" | "voos";
  rotulo: string;
  href: string;
  /** `null` = a origem falhou. */
  valor: number | null;
  /** Linha de contexto embaixo do número: "Próxima: ASM_AM_237, em 4 dias", "Em dia". */
  contexto: string | null;
  tom: TomDoNumero;
};

export type AreaDaFila = "escalas" | "disponibilidade" | "voos" | "copys" | "custos" | "sincronizacao" | "outras";
export type GrupoDaFila = "hoje" | "semana" | "depois";
export type TomDaFila = "perigo" | "atencao" | "neutro";

export type PendenciaDaFila = Omit<LinhaDaFila, "etiqueta" | "quantidade"> & {
  area: AreaDaFila;
  grupo: GrupoDaFila;
  tom: TomDaFila;
  etiqueta: string;
  quantidade: number;
};

export type FilaDoInicio = {
  /** Soma das pendências (uma linha pode valer várias). */
  total: number;
  /** Só as áreas com pendência, na ordem do menu. */
  areas: { area: AreaDaFila; rotulo: string; quantidade: number }[];
  /** Só os grupos com linha, do mais urgente para o menos. */
  grupos: { grupo: GrupoDaFila; linhas: PendenciaDaFila[] }[];
  /** O que não tem nenhuma pendência (faixa "Em dia"). */
  emDia: { chave: string; titulo: string; explicacao?: string }[];
  /** Origens que não carregaram: aparecem como aviso, sem derrubar o resto. */
  falhas: { origem: OrigemDoInicio; nome: string }[];
};

export type MasterclassesDoInicio = { total: number; href: string; periodos: { rotulo: string; quantidade: number }[] };

export type EventoDaSemana = EventoDaLista & { situacao: SituacaoNoCalendario };

export type Inicio = {
  /** Dia de hoje em São Paulo (AAAA-MM-DD). */
  hoje: string;
  numeros: NumeroDoInicio[];
  fila: FilaDoInicio;
  /** Escalas de Masterclass a concluir nos próximos 30 dias, por semana; `null` se as Escalas não carregaram. */
  masterclasses: MasterclassesDoInicio | null;
  tudoEmDia: boolean;
  /** Masterclasses à parte: muitas no mesmo dia, a agenda mostra só "N Masterclasses nesta semana". */
  proximos7Dias: { eventos: EventoDaSemana[]; masterclasses: EventoDaSemana[] } | null;
  ultimaSincronizacao: Date | null;
  sincronizacaoAtrasada: boolean;
};

const FONTES: { origem: OrigemDoInicio; nome: string; carregar: (agora: Date) => Promise<ItemDoInicio[]> }[] = [
  { origem: "escalas", nome: "Escalas", carregar: dasEscalas },
  { origem: "eventos", nome: "Eventos", carregar: dosEventos },
  { origem: "comunicacao", nome: "Comunicação", carregar: daComunicacao },
  // As pendências da logística no Início são as de voo (passagens a pedir e pedidos alterados).
  { origem: "logistica", nome: "Voos", carregar: daLogistica },
  { origem: "custos", nome: "Custos", carregar: dosCustos },
  { origem: "disponibilidade", nome: "Disponibilidade", carregar: daDisponibilidade },
];

/** Área de cada item (filtro da fila e contador do menu). Chave nova de outra frente cai em "Outras". */
const AREA_DA_CHAVE: Record<string, AreaDaFila> = {
  "escalas-a-montar": "escalas",
  "escalas-situacao": "escalas",
  "disponibilidade.enquetes-fechando": "disponibilidade",
  "voos-a-pedir": "voos",
  "compras-a-aprovar": "voos",
  "pedidos-alterados": "voos",
  "pedidos-com-impedimento": "voos",
  "comunicacao-falta-dado": "copys",
  "comunicacao-desatualizadas": "copys",
  "custos-para-auditar": "custos",
  "custos-criticos": "custos",
  "eventos-sem-codigo": "sincronizacao",
};

const AREAS: { area: AreaDaFila; rotulo: string }[] = [
  { area: "escalas", rotulo: "Escalas" },
  { area: "disponibilidade", rotulo: "Disponibilidade" },
  { area: "voos", rotulo: "Voos" },
  { area: "copys", rotulo: "Copys" },
  { area: "custos", rotulo: "Custos" },
  { area: "sincronizacao", rotulo: "Sincronização" },
  { area: "outras", rotulo: "Outras" },
];

/** Nome na faixa "Em dia" quando o título do item não se explica sozinho fora do cartão antigo. */
const TITULO_EM_DIA: Record<string, string> = {
  "escalas-situacao": "Aprovação de escalas",
  "escalas-a-montar": "Escalas de eventos",
  "disponibilidade.enquetes-fechando": "Enquetes de disponibilidade",
  "voos-a-pedir": "Pedidos de voo",
};

const CHAVE_SEM_CODIGO = "eventos-sem-codigo";
const CHAVE_ESCALAS_A_MONTAR = "escalas-a-montar";
const CHAVE_MASTERCLASSES = "escalas-a-montar-masterclass";

const DIAS_DA_SEMANA = 7;
const SINCRONIZACAO_ATRASADA_MS = 2 * 60 * 60 * 1000;

async function seguro<T>(nome: string, trabalho: () => Promise<T>): Promise<T | null> {
  try {
    return await trabalho();
  } catch (erro: unknown) {
    logger.error({ err: erro, origem: nome }, "falha ao carregar parte do Início");
    return null;
  }
}

export async function carregarResumos(agora: Date, fontes = FONTES): Promise<ResumoDaOrigem[]> {
  const resultados = await Promise.allSettled(fontes.map((fonte) => fonte.carregar(agora)));
  return resultados.map((resultado, indice): ResumoDaOrigem => {
    const { origem, nome } = fontes[indice]!;
    if (resultado.status === "fulfilled") return { origem, nome, ok: true, itens: resultado.value };
    logger.error({ err: resultado.reason, origem }, "falha ao carregar resumo do Início");
    return { origem, nome, ok: false };
  });
}

const UM_DIA_MS = 24 * 60 * 60 * 1000;
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / UM_DIA_MS);
const dataCurta = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;
const plural = (quantidade: number, um: string, varios: string) => `${quantidade} ${quantidade === 1 ? um : varios}`;

function grupoDaLinha(linha: LinhaDaFila, hoje: string): GrupoDaFila {
  if (linha.urgencia) return "hoje";
  if (linha.vence === null) return "depois";
  if (linha.vence <= hoje) return "hoje";
  return linha.vence <= somarDias(hoje, DIAS_DA_SEMANA - 1) ? "semana" : "depois";
}

function tomDaLinha(linha: LinhaDaFila, grupo: GrupoDaFila, hoje: string): TomDaFila {
  if (linha.urgencia === "critica") return "perigo";
  if (linha.urgencia === "agora") return "atencao";
  if (linha.vence !== null && linha.vence <= hoje) return "perigo";
  return grupo === "semana" ? "atencao" : "neutro";
}

function etiquetaPadrao(linha: LinhaDaFila, hoje: string): string {
  if (linha.urgencia === "critica") return "Atrasado";
  if (linha.vence === null || linha.urgencia === "agora") return linha.urgencia === "agora" ? "Resolver agora" : "Sem prazo";
  const dias = diasEntre(hoje, linha.vence);
  if (dias < 0) return "Atrasado";
  if (dias === 0) return "Hoje";
  return dias === 1 ? "Amanhã" : `Em ${dias} dias`;
}

/** Dentro de "Hoje": o crítico, depois o que vence hoje, depois o "resolver agora". Nos outros grupos, por data. */
function ordemDaLinha(linha: PendenciaDaFila): number {
  if (linha.urgencia === "critica") return 0;
  return linha.urgencia === "agora" ? 2 : 1;
}

function compararLinhas(a: PendenciaDaFila, b: PendenciaDaFila): number {
  const porUrgencia = ordemDaLinha(a) - ordemDaLinha(b);
  if (porUrgencia !== 0) return porUrgencia;
  if (a.vence !== b.vence) {
    if (a.vence === null) return 1;
    if (b.vence === null) return -1;
    return a.vence < b.vence ? -1 : 1;
  }
  return a.titulo.localeCompare(b.titulo, "pt-BR");
}

/** Item com pendência que ainda não monta as próprias linhas (chave nova de outra frente): uma linha só, sem prazo. */
function linhaGenerica(item: ItemDoInicio): LinhaDaFila {
  return {
    chave: item.chave,
    titulo: item.titulo,
    detalhe: item.exemplos.slice(0, 3).map((exemplo) => exemplo.rotulo).join(", "),
    href: item.href,
    acao: "Ver todos",
    vence: null,
    quantidade: item.quantidade,
  };
}

/** Escalas de Masterclass a concluir, por semana: esta (hoje + 6 dias), a seguinte e o resto. */
function masterclassesPorSemana(item: ItemDoInicio, hoje: string): MasterclassesDoInicio {
  const fimDestaSemana = somarDias(hoje, DIAS_DA_SEMANA - 1);
  const inicioDaProxima = somarDias(hoje, DIAS_DA_SEMANA);
  const fimDaProxima = somarDias(hoje, 2 * DIAS_DA_SEMANA - 1);
  const datas = item.datas ?? [];
  const nesta = datas.filter((data) => data <= fimDestaSemana).length;
  const naProxima = datas.filter((data) => data > fimDestaSemana && data <= fimDaProxima).length;
  return {
    total: item.quantidade,
    href: item.href,
    periodos: [
      { rotulo: "Esta semana", quantidade: nesta },
      { rotulo: `${dataCurta(inicioDaProxima)} a ${dataCurta(fimDaProxima)}`, quantidade: naProxima },
      { rotulo: "Depois", quantidade: Math.max(0, item.quantidade - nesta - naProxima) },
    ],
  };
}

/**
 * Junta os resumos no Painel de controle: números do topo, fila "Precisa de ação" e Masterclasses por semana. Pura: separada
 * para testar a ordem, o agrupamento por prazo e o tratamento de falha.
 */
export function montarInicio(resumos: ResumoDaOrigem[], hoje: string): Pick<Inicio, "numeros" | "fila" | "masterclasses" | "tudoEmDia"> {
  const itens = resumos.flatMap((resumo) => (resumo.ok ? resumo.itens : []));
  const porChave = new Map(itens.map((item) => [item.chave, item]));
  const falhas = resumos.filter((resumo) => !resumo.ok).map(({ origem, nome }) => ({ origem, nome }));

  // Evento sem código aparece uma vez só, como pendência de cadastro: sai das escalas a montar (e da conta delas).
  const semCodigo = new Set((porChave.get(CHAVE_SEM_CODIGO)?.fila ?? []).flatMap((linha) => (linha.eventoId ? [linha.eventoId] : [])));
  const escalaAMontarDe = new Set<string>();
  const linhasDoItem = (item: ItemDoInicio): LinhaDaFila[] => {
    if (item.semCartao) return [];
    if (item.fila === undefined) return item.quantidade > 0 ? [linhaGenerica(item)] : [];
    if (item.chave !== CHAVE_ESCALAS_A_MONTAR) return item.fila;
    return item.fila.filter((linha) => {
      const duplicada = linha.eventoId !== undefined && semCodigo.has(linha.eventoId);
      if (duplicada) escalaAMontarDe.add(linha.eventoId!);
      return !duplicada;
    });
  };
  const linhasPorChave = new Map(itens.map((item) => [item.chave, linhasDoItem(item)]));
  const quantidadeDe = (chave: string): number | null => {
    const item = porChave.get(chave);
    if (!item) return null;
    return chave === CHAVE_ESCALAS_A_MONTAR ? item.quantidade - escalaAMontarDe.size : item.quantidade;
  };

  const pendencias = itens.flatMap((item) =>
    (linhasPorChave.get(item.chave) ?? []).map((linha): PendenciaDaFila => {
      const grupo = grupoDaLinha(linha, hoje);
      const comEscala = item.chave === CHAVE_SEM_CODIGO && linha.eventoId !== undefined && escalaAMontarDe.has(linha.eventoId);
      return {
        ...linha,
        detalhe: comEscala ? `${linha.detalhe} · escala a montar` : linha.detalhe,
        area: AREA_DA_CHAVE[item.chave] ?? "outras",
        grupo,
        tom: tomDaLinha(linha, grupo, hoje),
        etiqueta: linha.etiqueta ?? etiquetaPadrao(linha, hoje),
        quantidade: linha.quantidade ?? 1,
      };
    }),
  );
  const soma = (linhas: PendenciaDaFila[]) => linhas.reduce((total, linha) => total + linha.quantidade, 0);
  const fila: FilaDoInicio = {
    total: soma(pendencias),
    areas: AREAS.map(({ area, rotulo }) => ({ area, rotulo, quantidade: soma(pendencias.filter((linha) => linha.area === area)) })).filter((area) => area.quantidade > 0),
    grupos: (["hoje", "semana", "depois"] as const)
      .map((grupo) => ({ grupo, linhas: pendencias.filter((linha) => linha.grupo === grupo).sort(compararLinhas) }))
      .filter((grupo) => grupo.linhas.length > 0),
    emDia: itens
      .filter((item) => !item.semCartao && item.chave !== CHAVE_MASTERCLASSES && quantidadeDe(item.chave) === 0)
      .map((item) => ({ chave: item.chave, titulo: TITULO_EM_DIA[item.chave] ?? item.titulo, explicacao: item.explicacao })),
    falhas,
  };

  const escalas = (linhasPorChave.get(CHAVE_ESCALAS_A_MONTAR) ?? []).map((linha) => pendencias.find((pendencia) => pendencia.chave === linha.chave)!).sort(compararLinhas);
  const aMontar = quantidadeDe(CHAVE_ESCALAS_A_MONTAR);
  const aguardando = quantidadeDe("escalas-aguardando-aprovacao");
  const faltaDado = quantidadeDe("comunicacao-falta-dado");
  const desatualizadas = quantidadeDe("comunicacao-desatualizadas");
  const copys = faltaDado === null || desatualizadas === null ? null : faltaDado + desatualizadas;
  const voos = quantidadeDe("voos-a-pedir");
  const voosAtrasados = (linhasPorChave.get("voos-a-pedir") ?? []).filter((linha) => linha.urgencia === "critica").length;
  const numero = (chave: NumeroDoInicio["chave"], rotulo: string, href: string, valor: number | null, pendente: { contexto: string; tom: TomDoNumero }): NumeroDoInicio => {
    if (valor === null) return { chave, rotulo, href, valor, contexto: null, tom: "neutro" };
    return valor === 0 ? { chave, rotulo, href, valor, contexto: "Em dia", tom: "sucesso" } : { chave, rotulo, href, valor, ...pendente };
  };

  const masterclasses = porChave.get(CHAVE_MASTERCLASSES);
  return {
    numeros: [
      numero("escalas", "Escalas a montar", "/escalas?situacao=a-montar", aMontar, {
        contexto: escalas[0] ? `Próxima: ${escalas[0].titulo}, ${escalas[0].etiqueta.toLowerCase()}` : "Abra a lista de escalas",
        tom: escalas.some((linha) => linha.grupo === "hoje") ? "perigo" : "atencao",
      }),
      numero("aprovacao", "Aguardando aprovação", "/escalas/aprovacao", aguardando, { contexto: "Esperando a líder", tom: "atencao" }),
      numero("copys", "Copys para reenviar", "/comunicacao", copys, {
        contexto: `${plural(desatualizadas ?? 0, "desatualizada", "desatualizadas")} · ${faltaDado ?? 0} com falta de dado`,
        tom: "atencao",
      }),
      numero("voos", "Voos a pedir", "/logistica/voos", voos, {
        contexto: `${plural(voosAtrasados, "atrasado", "atrasados")} · ${(voos ?? 0) - voosAtrasados} no prazo`,
        tom: voosAtrasados > 0 ? "perigo" : "atencao",
      }),
    ],
    fila,
    masterclasses: masterclasses ? masterclassesPorSemana(masterclasses, hoje) : null,
    tudoEmDia: falhas.length === 0 && itens.every((item) => item.quantidade === 0),
  };
}

/** Pendências por área, para os contadores do menu lateral. */
export function pendenciasPorArea(fila: FilaDoInicio): Partial<Record<AreaDaFila, number>> {
  return Object.fromEntries(fila.areas.map(({ area, quantidade }) => [area, quantidade]));
}

/** `resumos`: os já carregados nesta requisição (o menu lateral usa os mesmos), para não consultar duas vezes. */
export async function carregarInicio(agora: Date, resumos?: ResumoDaOrigem[]): Promise<Inicio> {
  const hoje = dataEmSaoPaulo(agora);
  const [dosFluxos, semana, ultimaSincronizacao] = await Promise.all([
    resumos ?? carregarResumos(agora),
    seguro("proximos-7-dias", async () =>
      (await criarConsultaDaEscala(await bancoParaLeitura()).eventosDaLista({ de: hoje, ate: somarDias(hoje, DIAS_DA_SEMANA) }))
        // Sem código o evento é pendência de cadastro (fica na fila), não agenda da semana.
        .filter((evento) => evento.status !== "CANCELADO" && evento.codigo !== null)
        .map((evento) => ({ ...evento, situacao: situacaoNoCalendario({ status: evento.status as StatusEvento, statusEscala: evento.statusEscala }) })),
    ),
    seguro("ultima-sincronizacao", async () => criarRepositorioCalendario(await bancoParaLeitura()).ultimaSincronizacao()),
  ]);
  return {
    hoje,
    ...montarInicio(dosFluxos, hoje),
    proximos7Dias: semana && {
      eventos: semana.filter((evento) => !ehMasterclass(evento)),
      masterclasses: semana.filter((evento) => ehMasterclass(evento)),
    },
    ultimaSincronizacao: ultimaSincronizacao ?? null,
    sincronizacaoAtrasada: ultimaSincronizacao !== null && ultimaSincronizacao !== undefined && agora.getTime() - ultimaSincronizacao.getTime() > SINCRONIZACAO_ATRASADA_MS,
  };
}
