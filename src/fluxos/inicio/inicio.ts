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
// Painel de controle (doc 08 §4): as linhas `fila` de cada item viram uma fila única, agrupada por prazo. As escalas
// entram por trilha e etapa, cada linha vencendo no prazo daquela etapa (docs/07 §4.12).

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
  /** O que vem pela frente e ainda não é pendência (trilhas que liberam em breve). */
  agenda?: ItemDaAgenda[];
};

export type ItemDaAgenda = { dia: string; rotulo: string; detalhe: string; href: string };

export type OrigemDoInicio = "escalas" | "eventos" | "comunicacao" | "logistica" | "custos" | "disponibilidade";

export type ResumoDaOrigem = { origem: OrigemDoInicio; nome: string } & ({ ok: true; itens: ItemDoInicio[] } | { ok: false });

export type TomDoNumero = "sucesso" | "neutro" | "atencao" | "perigo";

export type NumeroDoInicio = {
  chave: "enviar" | "aprovacao" | "copys" | "agencia";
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

export type PendenciaDaFila = Omit<LinhaDaFila, "etiqueta" | "quantidade" | "tom"> & {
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
  /** Trilhas que ainda não têm prazo correndo, pela data em que liberam; `null` se as Escalas não carregaram. */
  liberamEmBreve: ItemDaAgenda[] | null;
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
  "trilhas-a-enviar": "escalas",
  "trilhas-a-aprovar": "escalas",
  "disponibilidade.enquetes-fechando": "disponibilidade",
  "voos-a-pedir": "voos",
  "compras-a-aprovar": "voos",
  "pedidos-alterados": "voos",
  "pedidos-com-impedimento": "voos",
  "pedidos-para-revisar": "voos",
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
  "trilhas-a-enviar": "Envio das escalas",
  "trilhas-a-aprovar": "Aprovação das escalas",
  "disponibilidade.enquetes-fechando": "Enquetes de disponibilidade",
  "voos-a-pedir": "Pedidos de voo",
};

const CHAVE_SEM_CODIGO = "eventos-sem-codigo";
const CHAVE_A_ENVIAR = "trilhas-a-enviar";
const CHAVE_A_APROVAR = "trilhas-a-aprovar";
const CHAVE_VOOS_A_PEDIR = "voos-a-pedir";
const CHAVE_MASTERCLASSES = "escalas-a-montar-masterclass";
const CHAVE_LIBERAM_EM_BREVE = "trilhas-liberam-em-breve";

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
  if (linha.tom) return linha.tom;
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
export function montarInicio(resumos: ResumoDaOrigem[], hoje: string): Pick<Inicio, "numeros" | "fila" | "masterclasses" | "liberamEmBreve" | "tudoEmDia"> {
  const itens = resumos.flatMap((resumo) => (resumo.ok ? resumo.itens : []));
  const porChave = new Map(itens.map((item) => [item.chave, item]));
  const falhas = resumos.filter((resumo) => !resumo.ok).map(({ origem, nome }) => ({ origem, nome }));

  // O mesmo evento não aparece duas vezes pelo mesmo motivo:
  //  - sem código, ele é pendência de cadastro: as trilhas dele saem da fila (e a linha do cadastro avisa da escala);
  //  - com a trilha com voo pendente, "sem pedido de voo" é a mesma pendência: fica só a linha da trilha, com o prazo dela.
  const semCodigo = new Set((porChave.get(CHAVE_SEM_CODIGO)?.fila ?? []).flatMap((linha) => (linha.eventoId ? [linha.eventoId] : [])));
  const comTrilhaComVoo = new Set(
    [CHAVE_A_ENVIAR, CHAVE_A_APROVAR].flatMap((chave) => (porChave.get(chave)?.fila ?? []).flatMap((linha) => (linha.trilha?.tipo === "COM_VOO" && linha.eventoId && !semCodigo.has(linha.eventoId) ? [linha.eventoId] : []))),
  );
  const escalaAMontarDe = new Set<string>();
  const retiradas = new Map<string, number>();
  const linhasDoItem = (item: ItemDoInicio): LinhaDaFila[] => {
    if (item.semCartao) return [];
    if (item.fila === undefined) return item.quantidade > 0 ? [linhaGenerica(item)] : [];
    const repetida = (linha: LinhaDaFila): boolean => {
      if (linha.eventoId === undefined) return false;
      if (item.chave === CHAVE_A_ENVIAR || item.chave === CHAVE_A_APROVAR) {
        if (!semCodigo.has(linha.eventoId)) return false;
        escalaAMontarDe.add(linha.eventoId);
        return true;
      }
      return item.chave === CHAVE_VOOS_A_PEDIR && comTrilhaComVoo.has(linha.eventoId);
    };
    const ficam = item.fila.filter((linha) => !repetida(linha));
    retiradas.set(item.chave, item.fila.length - ficam.length);
    return ficam;
  };
  const linhasPorChave = new Map(itens.map((item) => [item.chave, linhasDoItem(item)]));
  const quantidadeDe = (chave: string): number | null => {
    const item = porChave.get(chave);
    return item ? Math.max(0, item.quantidade - (retiradas.get(chave) ?? 0)) : null;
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

  const pendenciasDe = (chave: string) => pendencias.filter((linha) => (linhasPorChave.get(chave) ?? []).some((daChave) => daChave.chave === linha.chave));
  /** "2 atrasadas · 2 em atenção", pelo prazo de cada trilha. */
  const peloPrazo = (linhas: PendenciaDaFila[]): { contexto: string; tom: TomDoNumero } => {
    const atrasadas = linhas.filter((linha) => linha.tom === "perigo").length;
    const emAtencao = linhas.filter((linha) => linha.tom === "atencao").length;
    if (atrasadas === 0 && emAtencao === 0) return { contexto: linhas.length === 1 ? "No prazo" : "Todas no prazo", tom: "neutro" };
    const partes = [atrasadas > 0 ? plural(atrasadas, "atrasada", "atrasadas") : null, emAtencao > 0 ? `${emAtencao} em atenção` : null].filter(Boolean);
    return { contexto: partes.join(" · "), tom: atrasadas > 0 ? "perigo" : "atencao" };
  };
  const aEnviar = quantidadeDe(CHAVE_A_ENVIAR);
  const aAprovar = quantidadeDe(CHAVE_A_APROVAR);
  const faltaDado = quantidadeDe("comunicacao-falta-dado");
  const desatualizadas = quantidadeDe("comunicacao-desatualizadas");
  const copys = faltaDado === null || desatualizadas === null ? null : faltaDado + desatualizadas;
  const comAAgencia = quantidadeDe("pedidos-com-a-agencia");
  const comImpedimento = quantidadeDe("pedidos-com-impedimento") ?? 0;
  const numero = (chave: NumeroDoInicio["chave"], rotulo: string, href: string, valor: number | null, pendente: { contexto: string; tom: TomDoNumero }, emDia = "Em dia"): NumeroDoInicio => {
    if (valor === null) return { chave, rotulo, href, valor, contexto: null, tom: "neutro" };
    return valor === 0 ? { chave, rotulo, href, valor, contexto: emDia, tom: "sucesso" } : { chave, rotulo, href, valor, ...pendente };
  };

  const masterclasses = porChave.get(CHAVE_MASTERCLASSES);
  return {
    numeros: [
      numero("enviar", "Escalas a enviar", "/dashboard/operacional", aEnviar, peloPrazo(pendenciasDe(CHAVE_A_ENVIAR))),
      numero("aprovacao", "Aguardando aprovação", "/escalas/aprovacao", aAprovar, peloPrazo(pendenciasDe(CHAVE_A_APROVAR))),
      numero("copys", "Copys para reenviar", "/comunicacao", copys, {
        contexto: `${plural(desatualizadas ?? 0, "desatualizada", "desatualizadas")} · ${faltaDado ?? 0} com falta de dado`,
        tom: "atencao",
      }),
      // Quem age é a agência: o número só pede atenção quando ela avisou que travou.
      numero(
        "agencia",
        "Com a agência",
        "/dashboard/agencia",
        comAAgencia,
        comImpedimento > 0 ? { contexto: `${comImpedimento} com impedimento`, tom: "atencao" } : { contexto: "Nenhum com impedimento", tom: "neutro" },
        "Nenhum pedido aberto",
      ),
    ],
    fila,
    masterclasses: masterclasses ? masterclassesPorSemana(masterclasses, hoje) : null,
    liberamEmBreve: porChave.get(CHAVE_LIBERAM_EM_BREVE)?.agenda ?? null,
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
