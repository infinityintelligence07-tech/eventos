import { dataEmSaoPaulo } from "./datas";

// Dashboard · Staff (doc 08 §4.2): os apontamentos por pessoa num período. Puro: recebe as linhas já contadas.
//
// Como cada número é contado (o repositório segue estas definições):
// - serviu: eventos do período, que já começaram, em que a pessoa aceitou (contaComoServiu: só ACEITA).
//   Sugerida e convidada não contam, nem recusada nem cancelada. Não é presença;
// - desmarcou: eventos do período em que a pessoa recusou ou foi tirada da escala depois de avisada e não ficou
//   em nenhuma outra função do evento. O sistema não guarda se foi a pessoa que pediu ou o time que tirou;
// - convocações: eventos do período em que a pessoa entrou na escala (ficando ou não);
// - enquetes recebidas: enquetes de disponibilidade abertas no período (toda enquete vai para o staff ativo),
//   a partir do cadastro da pessoa; respondidas: as que têm ao menos uma resposta dela.

export type StaffDosIndicadores = {
  pessoaId: string;
  nome: string;
  poloCodigo: string | null;
  poloNome: string | null;
  funcoes: { codigo: string; nome: string }[];
  serviu: number;
  convocacoes: number;
  desmarcou: number;
  enquetesRecebidas: number;
  enquetesRespondidas: number;
  ultimoEvento: { codigo: string | null; nome: string; dataInicio: string } | null;
};

export const ORDENS_DO_STAFF = ["serviu", "desmarcou", "responde", "nao-responde", "nome"] as const;
export type OrdemDoStaff = (typeof ORDENS_DO_STAFF)[number];

export type FiltrosDoStaff = {
  polo: string | null;
  funcao: string | null;
  busca: string;
  ordem: OrdemDoStaff;
  /** Separa a tabela em um bloco por polo. */
  porPolo: boolean;
};

export type NumerosDoStaff = {
  cadastrados: number;
  serviram: number;
  participacoes: number;
  /** Eventos por pessoa, entre quem serviu. Uma casa decimal. */
  mediaPorPessoa: number | null;
  desmarcacoes: number;
  convocacoes: number;
  /** 0 a 100; nulo sem convocação. */
  taxaDeDesmarcacao: number | null;
  /** Respostas ÷ enquetes recebidas, 0 a 100; nulo sem enquete no período. */
  taxaDeResposta: number | null;
  nuncaResponderam: number;
};

export type GrupoDoStaff = { poloCodigo: string | null; poloNome: string; total: number; pessoas: StaffDosIndicadores[] };

export type IndicadoresDoStaff = {
  numeros: NumerosDoStaff;
  destaques: {
    maisServem: StaffDosIndicadores[];
    maisDesmarcam: StaffDosIndicadores[];
    maisRespondem: StaffDosIndicadores[];
    nuncaRespondem: StaffDosIndicadores[];
  };
  /** Pessoas depois dos filtros, na ordem pedida (sem o limite da tela). */
  pessoas: StaffDosIndicadores[];
};

export const DESTAQUES_POR_BLOCO = 5;
export const PAGINA_DO_STAFF = 50;

const porNome = (a: StaffDosIndicadores, b: StaffDosIndicadores) => a.nome.localeCompare(b.nome, "pt-BR");
const taxa = (parte: number, total: number) => (total > 0 ? parte / total : 0);

const COMPARADORES: Record<OrdemDoStaff, (a: StaffDosIndicadores, b: StaffDosIndicadores) => number> = {
  serviu: (a, b) => b.serviu - a.serviu || porNome(a, b),
  desmarcou: (a, b) => b.desmarcou - a.desmarcou || taxa(b.desmarcou, b.convocacoes) - taxa(a.desmarcou, a.convocacoes) || porNome(a, b),
  responde: (a, b) =>
    b.enquetesRespondidas - a.enquetesRespondidas || taxa(b.enquetesRespondidas, b.enquetesRecebidas) - taxa(a.enquetesRespondidas, a.enquetesRecebidas) || porNome(a, b),
  // Quem recebeu enquete e respondeu menos vem primeiro; quem não recebeu nenhuma fica no fim.
  "nao-responde": (a, b) =>
    Number(b.enquetesRecebidas > 0) - Number(a.enquetesRecebidas > 0) ||
    taxa(a.enquetesRespondidas, a.enquetesRecebidas) - taxa(b.enquetesRespondidas, b.enquetesRecebidas) ||
    b.enquetesRecebidas - a.enquetesRecebidas ||
    porNome(a, b),
  nome: porNome,
};

const normalizar = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Polo e função filtram números, destaques, tabela e o bloco sem servir. A busca por nome não entra aqui. */
function noRecorte(pessoa: StaffDosIndicadores, filtros: Pick<FiltrosDoStaff, "polo" | "funcao">): boolean {
  return (!filtros.polo || pessoa.poloCodigo === filtros.polo) && (!filtros.funcao || pessoa.funcoes.some((funcao) => funcao.codigo === filtros.funcao));
}

export function lerFiltrosDoStaff(
  pedido: { polo?: string | null; funcao?: string | null; busca?: string | null; ordem?: string | null; agrupar?: string | null },
  opcoes: { polos: { codigo: string }[]; funcoes: { codigo: string }[] },
): FiltrosDoStaff {
  return {
    polo: opcoes.polos.some((opcao) => opcao.codigo === pedido.polo) ? pedido.polo! : null,
    funcao: opcoes.funcoes.some((opcao) => opcao.codigo === pedido.funcao) ? pedido.funcao! : null,
    busca: (pedido.busca ?? "").trim().slice(0, 80),
    ordem: ORDENS_DO_STAFF.find((ordem) => ordem === pedido.ordem) ?? "serviu",
    porPolo: pedido.agrupar !== "nao",
  };
}

/** Quantas linhas a tabela mostra: de PAGINA_DO_STAFF em PAGINA_DO_STAFF, a partir do `limite` da URL. */
export function limiteDoStaff(pedido: string | string[] | undefined): number {
  const numero = typeof pedido === "string" && /^\d{1,5}$/.test(pedido) ? Number(pedido) : PAGINA_DO_STAFF;
  return Math.max(PAGINA_DO_STAFF, Math.min(numero, 5000));
}

export function nuncaRespondeu(pessoa: StaffDosIndicadores): boolean {
  return pessoa.enquetesRecebidas > 0 && pessoa.enquetesRespondidas === 0;
}

/**
 * Números, destaques e tabela. Polo e função filtram tudo (números e destaques também); a busca por nome filtra só
 * a tabela, para os destaques não mudarem a cada letra digitada.
 */
export function montarIndicadoresDoStaff(staff: StaffDosIndicadores[], filtros: FiltrosDoStaff): IndicadoresDoStaff {
  const recorte = staff.filter((pessoa) => noRecorte(pessoa, filtros));

  const serviram = recorte.filter((pessoa) => pessoa.serviu > 0);
  const participacoes = recorte.reduce((soma, pessoa) => soma + pessoa.serviu, 0);
  const desmarcacoes = recorte.reduce((soma, pessoa) => soma + pessoa.desmarcou, 0);
  const convocacoes = recorte.reduce((soma, pessoa) => soma + pessoa.convocacoes, 0);
  const recebidas = recorte.reduce((soma, pessoa) => soma + pessoa.enquetesRecebidas, 0);
  const respondidas = recorte.reduce((soma, pessoa) => soma + pessoa.enquetesRespondidas, 0);
  const nunca = recorte.filter(nuncaRespondeu);

  const destaque = (elegivel: (pessoa: StaffDosIndicadores) => boolean, ordem: OrdemDoStaff) =>
    recorte.filter(elegivel).sort(COMPARADORES[ordem]).slice(0, DESTAQUES_POR_BLOCO);

  const busca = normalizar(filtros.busca);
  const pessoas = recorte.filter((pessoa) => !busca || normalizar(pessoa.nome).includes(busca)).sort(COMPARADORES[filtros.ordem]);

  return {
    numeros: {
      cadastrados: recorte.length,
      serviram: serviram.length,
      participacoes,
      mediaPorPessoa: serviram.length > 0 ? Math.round((participacoes / serviram.length) * 10) / 10 : null,
      desmarcacoes,
      convocacoes,
      taxaDeDesmarcacao: convocacoes > 0 ? Math.round((desmarcacoes / convocacoes) * 100) : null,
      taxaDeResposta: recebidas > 0 ? Math.round((respondidas / recebidas) * 100) : null,
      nuncaResponderam: nunca.length,
    },
    destaques: {
      maisServem: destaque((pessoa) => pessoa.serviu > 0, "serviu"),
      maisDesmarcam: destaque((pessoa) => pessoa.desmarcou > 0, "desmarcou"),
      maisRespondem: destaque((pessoa) => pessoa.enquetesRespondidas > 0, "responde"),
      nuncaRespondem: destaque(nuncaRespondeu, "nao-responde"),
    },
    pessoas,
  };
}

/**
 * As primeiras `limite` pessoas, em blocos por polo (ou num bloco só). Os polos vêm em ordem alfabética, "Sem polo"
 * por último; dentro do bloco vale a ordem recebida. `total` é o tamanho do bloco inteiro, antes do limite.
 */
export function agruparPorPolo(pessoas: StaffDosIndicadores[], porPolo: boolean, limite: number): GrupoDoStaff[] {
  if (!porPolo) return pessoas.length === 0 ? [] : [{ poloCodigo: null, poloNome: "", total: pessoas.length, pessoas: pessoas.slice(0, limite) }];
  const grupos = new Map<string, GrupoDoStaff>();
  for (const pessoa of pessoas) {
    const chave = pessoa.poloCodigo ?? "";
    const grupo = grupos.get(chave) ?? { poloCodigo: pessoa.poloCodigo, poloNome: pessoa.poloNome ?? "Sem polo", total: 0, pessoas: [] };
    grupo.total += 1;
    grupo.pessoas.push(pessoa);
    grupos.set(chave, grupo);
  }
  const ordenados = [...grupos.values()].sort((a, b) => Number(a.poloCodigo === null) - Number(b.poloCodigo === null) || a.poloNome.localeCompare(b.poloNome, "pt-BR"));
  let restam = limite;
  const visiveis: GrupoDoStaff[] = [];
  for (const grupo of ordenados) {
    if (restam <= 0) break;
    visiveis.push({ ...grupo, pessoas: grupo.pessoas.slice(0, restam) });
    restam -= Math.min(restam, grupo.pessoas.length);
  }
  return visiveis;
}

// Quem está há vários eventos seguidos do próprio polo sem servir (doc 08 §4.2, doc 07 §4.19).
//
// Conta só evento do polo da pessoa: o polo do cadastro (pessoa_evento.polo_id) e, se estiver vazio, o do vínculo
// ativo mais recente (core.vinculo.polo_id). Servir em outro polo não quebra a sequência nem vira "último serviço".
//
// Evento já ocorrido é aquele cujo início é anterior ou igual a `agora` (instante, não o dia). O dia mostrado é o
// desse início em America/Sao_Paulo. Evento que ainda não começou não soma, não quebra e não conta como último
// serviço — mesmo que a pessoa já esteja na escala. Evento cancelado também não: nem soma, nem quebra.
//
// A sequência atual é a do fim da linha do tempo, do mais recente para trás, até um evento em que a pessoa serviu.
// Um buraco antigo, anterior a um serviço, não entra. Quem nunca serviu no polo acumula todos os já ocorridos.
// No mesmo instante, o id maior é o mais recente. "Serviu" aqui é só quem aceitou (convocação ACEITA). Sugerida e
// convidada não contam, nem recusada nem cancelada. Não é presença nem check-in.
// A ordem é a maior sequência primeiro; no empate, o último serviço mais antigo (quem nunca serviu é o mais antigo e
// vem na frente); o nome em pt-BR fecha. A tela mostra no máximo TETO_DO_BLOCO_SEM_SERVIR, salvo `semServir=todos`.

/** A partir deste tamanho a pessoa aparece no bloco. */
export const MINIMO_DE_EVENTOS_SEM_SERVIR = 2;

/** Status de `convocacao.status`. Confirmado na escala = aceitou. Não existe status CONFIRMADA. */
export const STATUS_DA_CONVOCACAO = ["SUGERIDA", "CONVIDADA", "ACEITA", "RECUSADA", "CANCELADA"] as const;

/**
 * Único status que conta como serviu: a pessoa aceitou e está na escala final.
 * A coluna do período, o último evento dessa tabela e a sequência sem servir usam este valor.
 * Sugerida e convidada não contam. Não é presença.
 */
export const STATUS_QUE_CONTA_COMO_SERVIU = "ACEITA" as const;

/** Verdadeiro só para `STATUS_QUE_CONTA_COMO_SERVIU`. */
export function contaComoServiu(status: string): boolean {
  return status === STATUS_QUE_CONTA_COMO_SERVIU;
}

/** Quantas pessoas o bloco mostra antes de "Ver todas". A sentença da sequência usa o mesmo número, salvo `semServir=todos`. */
export const TETO_DO_BLOCO_SEM_SERVIR = 8;

/** Só o valor `todos` na URL abre a lista inteira. Qualquer outro texto fica no teto. */
export function verTodasSemServir(pedido: string | string[] | null | undefined): boolean {
  return pedido === "todos";
}

/** As primeiras pessoas do bloco, ou a lista inteira quando a URL pede `todos`. Não reordena. */
export function cortarSemServir<T>(lista: readonly T[], verTodas: boolean): T[] {
  return verTodas ? [...lista] : lista.slice(0, TETO_DO_BLOCO_SEM_SERVIR);
}

/** Rótulo do chip: o total do recorte, não só as linhas visíveis. */
export function rotuloDoBlocoSemServir(total: number): string {
  return `${total.toLocaleString("pt-BR")} ${total === 1 ? "pessoa" : "pessoas"}`;
}

/** Staff ativo, só para calcular. Os ids de polo não vão para a tela. Sem e-mail, telefone ou CPF. */
export type PessoaDaSequencia = {
  pessoaId: string;
  nome: string;
  /** `eventos.pessoa_evento.polo_id`. Tem prioridade sobre o vínculo. */
  poloDoCadastroId: string | null;
  /** `core.vinculo.polo_id` do vínculo ativo mais recente. Só vale quando o cadastro não tem polo. */
  poloDoVinculoId: string | null;
};

export type EventoDaSequencia = {
  id: string;
  poloId: string | null;
  /** Início em ISO 8601. A comparação com `agora` é deste instante. */
  inicio: string;
  cancelado: boolean;
};

/** Evento em que a pessoa serviu. A leitura só manda convocação que `contaComoServiu` aceita. */
export type ServicoNaSequencia = { pessoaId: string; eventoId: string };

export type BaseDaSequenciaSemServir = {
  pessoas: PessoaDaSequencia[];
  eventos: EventoDaSequencia[];
  serviram: ServicoNaSequencia[];
};

/** O que a tela recebe: nome, tamanho da sequência e a data do último serviço. O id só existe para o link. */
export type PessoaSemServir = {
  pessoaId: string;
  nome: string;
  /** Tamanho da sequência atual. */
  eventosSemServir: number;
  /** Dia (AAAA-MM-DD) em São Paulo do último evento do polo em que serviu. Nulo = nunca serviu nesse polo. */
  ultimoServico: string | null;
};

/**
 * Maior sequência primeiro. No empate, o último serviço mais antigo; quem nunca serviu (`null`) é o caso mais antigo
 * e vem antes. O nome em pt-BR fecha; o id só separa homônimos.
 */
export function ordenarSemServir(lista: readonly PessoaSemServir[]): PessoaSemServir[] {
  return [...lista].sort(compararSemServir);
}

function compararSemServir(a: PessoaSemServir, b: PessoaSemServir): number {
  return b.eventosSemServir - a.eventosSemServir || compararUltimoServico(a.ultimoServico, b.ultimoServico) || a.nome.localeCompare(b.nome, "pt-BR") || a.pessoaId.localeCompare(b.pessoaId);
}

/** `null` (nunca serviu) é anterior a qualquer data. As datas são AAAA-MM-DD. */
function compararUltimoServico(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

const chaveDoServico = (pessoaId: string, eventoId: string) => `${pessoaId}\0${eventoId}`;

function jaOcorreu(inicio: string, agoraMs: number): boolean {
  const valor = new Date(inicio).getTime();
  return !Number.isNaN(valor) && valor <= agoraMs;
}

/**
 * Quem está na sequência atual de pelo menos `MINIMO_DE_EVENTOS_SEM_SERVIR` eventos do polo sem servir.
 * A ordem é a de `ordenarSemServir`.
 */
export function quemEstaHaEventosSeguidosSemServir(
  pessoas: readonly PessoaDaSequencia[],
  eventos: readonly EventoDaSequencia[],
  serviram: readonly ServicoNaSequencia[],
  agora: Date,
): PessoaSemServir[] {
  const agoraMs = agora.getTime();
  const serviu = new Set(serviram.map((item) => chaveDoServico(item.pessoaId, item.eventoId)));
  const vistos = new Set<string>();
  const porPolo = new Map<string, EventoDaSequencia[]>();
  for (const evento of eventos) {
    if (vistos.has(evento.id)) continue;
    vistos.add(evento.id);
    if (evento.cancelado || evento.poloId === null || !jaOcorreu(evento.inicio, agoraMs)) continue;
    const doPolo = porPolo.get(evento.poloId) ?? [];
    doPolo.push(evento);
    porPolo.set(evento.poloId, doPolo);
  }
  for (const doPolo of porPolo.values()) {
    doPolo.sort((a, b) => {
      const porInicio = new Date(b.inicio).getTime() - new Date(a.inicio).getTime();
      return porInicio !== 0 ? porInicio : b.id.localeCompare(a.id);
    });
  }

  const resultado: PessoaSemServir[] = [];
  const pessoasVistas = new Set<string>();
  for (const pessoa of pessoas) {
    if (pessoasVistas.has(pessoa.pessoaId)) continue;
    pessoasVistas.add(pessoa.pessoaId);
    const poloId = pessoa.poloDoCadastroId ?? pessoa.poloDoVinculoId;
    if (!poloId) continue;
    const doPolo = porPolo.get(poloId);
    if (!doPolo) continue;
    let eventosSemServir = 0;
    let ultimoServico: string | null = null;
    for (const evento of doPolo) {
      if (serviu.has(chaveDoServico(pessoa.pessoaId, evento.id))) {
        ultimoServico = dataEmSaoPaulo(new Date(evento.inicio));
        break;
      }
      eventosSemServir += 1;
    }
    if (eventosSemServir >= MINIMO_DE_EVENTOS_SEM_SERVIR) {
      resultado.push({ pessoaId: pessoa.pessoaId, nome: pessoa.nome, eventosSemServir, ultimoServico });
    }
  }
  return ordenarSemServir(resultado);
}

/**
 * Polo e função da dash limitam quem entra. O retorno não leva polo nem função: a tela só mostra nome, quantidade e data.
 * Quem não está no staff ativo (a lista já filtrada na leitura) fica de fora. A ordem recebida se mantém.
 */
export function semServirNoRecorte(
  lista: readonly PessoaSemServir[],
  staff: readonly StaffDosIndicadores[],
  filtros: Pick<FiltrosDoStaff, "polo" | "funcao">,
): PessoaSemServir[] {
  const porId = new Map(staff.map((pessoa) => [pessoa.pessoaId, pessoa]));
  return lista.filter((item) => {
    const pessoa = porId.get(item.pessoaId);
    return pessoa !== undefined && noRecorte(pessoa, filtros);
  });
}
