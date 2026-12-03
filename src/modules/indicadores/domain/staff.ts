// Dashboard · Staff (doc 08 §4.2): os apontamentos por pessoa num período. Puro: recebe as linhas já contadas.
//
// Como cada número é contado (o repositório segue estas definições):
// - serviu: eventos do período, que já começaram, em que a pessoa está na escala (convocação que ocupa vaga);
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
  const recorte = staff.filter(
    (pessoa) => (!filtros.polo || pessoa.poloCodigo === filtros.polo) && (!filtros.funcao || pessoa.funcoes.some((funcao) => funcao.codigo === filtros.funcao)),
  );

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
