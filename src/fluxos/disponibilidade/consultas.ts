import { bancoParaLeitura, type LinhaDaFila } from "@/fluxos/_base";
import { ordenarFuncoes } from "@/modules/escala";
import {
  caminhoDeResposta,
  criarConsultaDisponibilidade,
  descricaoDoFechamento,
  DIAS_PARA_AVISAR_FECHAMENTO,
  type EnqueteNaLista,
  type EventoDaEnquete,
  fechaEmNoCampo,
  fechaEmPadrao,
  filtrarLinhas,
  type FiltrosDaMatriz,
  type LinhaDaMatriz,
  montarMatriz,
  type OpcoesDaDisponibilidade,
  ordenarPorQuemPode,
  periodoPadrao,
  podeEmAlgumEvento,
  type Resposta,
  type SituacaoDaEnquete,
  situacaoDaEnquete,
  textoDoConvite,
  type TotalDoEvento,
  tituloSugerido,
} from "@/modules/disponibilidade";

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORMATO_DIA = /^\d{4}-\d{2}-\d{2}$/;

export type FiltroDaListaDeEnquetes = "abertas" | "encerradas" | null;

export type ListaDeEnquetes = {
  enquetes: (EnqueteNaLista & { situacao: SituacaoDaEnquete })[];
  totalDeStaff: number;
  quantidade: { abertas: number; encerradas: number; todas: number };
};

export async function listarEnquetes(filtro: FiltroDaListaDeEnquetes, agora: Date): Promise<ListaDeEnquetes> {
  const consulta = criarConsultaDisponibilidade(await bancoParaLeitura());
  const [todas, totalDeStaff] = await Promise.all([consulta.listarEnquetes(), consulta.totalDeStaffAtivo()]);
  const comSituacao = todas.map((enquete) => ({ ...enquete, situacao: situacaoDaEnquete(enquete.fechaEm, agora) }));
  const abertas = comSituacao.filter((enquete) => enquete.situacao === "ABERTA").length;
  return {
    enquetes: comSituacao.filter((enquete) => filtro === null || enquete.situacao === (filtro === "abertas" ? "ABERTA" : "ENCERRADA")),
    totalDeStaff,
    quantidade: { abertas, encerradas: comSituacao.length - abertas, todas: comSituacao.length },
  };
}

export type PessoaDoRegistro = { pessoaId: string; nome: string; funcoes: string };

export type EnqueteCarregada = {
  id: string;
  titulo: string;
  fechaEm: Date;
  fechaEmNoCampo: string;
  /** Padrão para "Reabrir": 7 dias a partir de hoje. */
  reabrirAte: string;
  situacao: SituacaoDaEnquete;
  descricaoDoFechamento: string;
  convite: string;
  /** Endereço em que o próprio staff responde; nulo sem o endereço do site. */
  linkDeResposta: string | null;
  eventos: EventoDaEnquete[];
  totais: TotalDoEvento[];
  totalDeStaff: number;
  responderam: number;
  /** Pessoas que marcaram "posso" em pelo menos um evento da enquete. */
  podem: number;
  /** Linhas depois dos filtros, com quem disse que pode primeiro. */
  linhas: LinhaDaMatriz[];
  /** Todo o staff, para o painel "Registrar resposta" (só nome e função, sem telefone). */
  pessoas: PessoaDoRegistro[];
  respostasPorPessoa: Record<string, Record<string, Resposta>>;
  opcoes: Pick<OpcoesDaDisponibilidade, "polos" | "funcoes">;
};

/** Nulo = enquete não encontrada. */
export async function carregarEnquete(enqueteId: string, filtros: FiltrosDaMatriz, agora: Date, enderecoDoSite: string | null = null): Promise<EnqueteCarregada | null> {
  if (!FORMATO_UUID.test(enqueteId)) return null;
  const consulta = criarConsultaDisponibilidade(await bancoParaLeitura());
  const enquete = await consulta.enquete(enqueteId);
  if (!enquete) return null;

  const eventoIds = enquete.eventos.map((evento) => evento.id);
  const [staffBruto, respostas, opcoes] = await Promise.all([consulta.staffAtivo(), consulta.respostasDosEventos(eventoIds), consulta.opcoesDeFiltro()]);
  const staff = staffBruto.map((pessoa) => ({ ...pessoa, funcoes: ordenarFuncoes(pessoa.funcoes) }));
  const matriz = montarMatriz(staff, eventoIds, respostas);
  const linkDeResposta = enderecoDoSite ? `${enderecoDoSite.replace(/\/+$/, "")}${caminhoDeResposta(enquete.id)}` : null;

  return {
    id: enquete.id,
    titulo: enquete.titulo,
    fechaEm: enquete.fechaEm,
    fechaEmNoCampo: fechaEmNoCampo(enquete.fechaEm),
    reabrirAte: fechaEmPadrao(agora),
    situacao: situacaoDaEnquete(enquete.fechaEm, agora),
    descricaoDoFechamento: descricaoDoFechamento(enquete.fechaEm, agora),
    convite: textoDoConvite({ titulo: enquete.titulo, fechaEm: enquete.fechaEm, eventos: enquete.eventos, link: linkDeResposta }),
    linkDeResposta,
    eventos: enquete.eventos,
    totais: matriz.totais,
    totalDeStaff: staff.length,
    responderam: matriz.responderam,
    podem: matriz.linhas.filter(podeEmAlgumEvento).length,
    linhas: ordenarPorQuemPode(filtrarLinhas(matriz.linhas, filtros)),
    pessoas: staff.map((pessoa) => ({ pessoaId: pessoa.pessoaId, nome: pessoa.nome, funcoes: pessoa.funcoes.map((funcao) => funcao.nome).join(", ") })),
    respostasPorPessoa: Object.fromEntries(matriz.linhas.map((linha) => [linha.pessoa.pessoaId, linha.respostas])),
    opcoes: { polos: opcoes.polos, funcoes: ordenarFuncoes(opcoes.funcoes) },
  };
}

export type FiltrosDaNovaEnquete = { de?: string | null; ate?: string | null; polo?: string | null; tipo?: string | null };

export type NovaEnquete = {
  periodo: { de: string; ate: string };
  polo: string | null;
  tipo: string | null;
  tituloSugerido: string;
  fechaEmPadrao: string;
  eventos: EventoDaEnquete[];
  opcoes: Pick<OpcoesDaDisponibilidade, "polos" | "tipos">;
};

export async function carregarNovaEnquete(filtros: FiltrosDaNovaEnquete, agora: Date): Promise<NovaEnquete> {
  const padrao = periodoPadrao(agora);
  const de = filtros.de && FORMATO_DIA.test(filtros.de) ? filtros.de : padrao.de;
  const ateInformado = filtros.ate && FORMATO_DIA.test(filtros.ate) ? filtros.ate : padrao.ate;
  const ate = ateInformado < de ? de : ateInformado;

  const consulta = criarConsultaDisponibilidade(await bancoParaLeitura());
  const opcoes = await consulta.opcoesDeFiltro();
  const polo = opcoes.polos.some((item) => item.codigo === filtros.polo) ? filtros.polo! : null;
  const tipo = opcoes.tipos.some((item) => item.sigla === filtros.tipo) ? filtros.tipo! : null;
  const eventos = await consulta.eventosParaEnquete({ de, ate, poloCodigo: polo, tipoSigla: tipo });

  return {
    periodo: { de, ate },
    polo,
    tipo,
    tituloSugerido: tituloSugerido(de, ate),
    fechaEmPadrao: fechaEmPadrao(agora),
    eventos,
    opcoes: { polos: opcoes.polos, tipos: opcoes.tipos },
  };
}

/** Contrato docs/07 §7.3: cada aba entrega os itens dela para o Início. */
export type ItemDoInicio = {
  chave: string;
  titulo: string;
  quantidade: number;
  href: string;
  /** Até 6. */
  exemplos: { rotulo: string; detalhe?: string; href: string }[];
  /** Linhas da fila "Precisa de ação" do Painel de controle. */
  fila?: LinhaDaFila[];
};

const LIMITE_DE_EXEMPLOS = 6;

const FUSO = "America/Sao_Paulo";
const diaEmSaoPaulo = (instante: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(instante);
const horaEmSaoPaulo = (instante: Date) => new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(instante);
const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/** `3 de “Novembro” e 1 de “Dezembro”`: os títulos das enquetes de uma linha, com quantas têm cada título. */
function titulosAgrupados(titulos: string[]): string {
  const contagem = new Map<string, number>();
  for (const titulo of titulos) contagem.set(titulo, (contagem.get(titulo) ?? 0) + 1);
  const partes = [...contagem.entries()].map(([titulo, quantas]) => `${quantas} de “${titulo}”`);
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}` : (partes[0] ?? "");
}

/** Fila do Painel de controle: as enquetes que fecham no mesmo dia viram uma linha só. */
function filaDasEnquetes(fechando: { id: string; titulo: string; fechaEm: Date }[], agora: Date): LinhaDaFila[] {
  const hoje = diaEmSaoPaulo(agora);
  const amanha = diaEmSaoPaulo(new Date(agora.getTime() + 24 * 60 * 60 * 1000));
  const porDia = new Map<string, typeof fechando>();
  for (const enquete of fechando) {
    const dia = diaEmSaoPaulo(enquete.fechaEm);
    porDia.set(dia, [...(porDia.get(dia) ?? []), enquete]);
  }
  return [...porDia.entries()].map(([dia, doDia]): LinhaDaFila => {
    const quando = dia === hoje ? "hoje" : dia === amanha ? "amanhã" : `em ${diaCurto(dia)}`;
    const horas = new Set(doDia.map((enquete) => horaEmSaoPaulo(enquete.fechaEm)));
    const [primeira] = doDia;
    const uma = doDia.length === 1;
    return {
      chave: `enquetes-fechando-${dia}`,
      titulo: uma ? `Enquete “${primeira!.titulo}” fecha ${quando}` : `${doDia.length} enquetes de disponibilidade fecham ${quando}`,
      detalhe: uma ? descricaoDoFechamento(primeira!.fechaEm, agora) : titulosAgrupados(doDia.map((enquete) => enquete.titulo)),
      href: uma ? `/disponibilidade/${primeira!.id}` : "/disponibilidade?situacao=abertas",
      acao: "Ver respostas",
      vence: dia,
      etiqueta: horas.size === 1 ? `Fecha às ${[...horas][0]}` : undefined,
      quantidade: doDia.length,
    };
  });
}

/** Enquetes abertas que fecham em até 3 dias. */
export async function resumoParaInicio(agora: Date): Promise<ItemDoInicio[]> {
  const limite = new Date(agora.getTime() + DIAS_PARA_AVISAR_FECHAMENTO * 24 * 60 * 60 * 1000);
  const fechando = await criarConsultaDisponibilidade(await bancoParaLeitura()).enquetesFechandoAte(agora, limite);
  return [
    {
      chave: "disponibilidade.enquetes-fechando",
      titulo: "Enquetes que fecham em até 3 dias",
      quantidade: fechando.length,
      href: "/disponibilidade?situacao=abertas",
      exemplos: fechando.slice(0, LIMITE_DE_EXEMPLOS).map((enquete) => ({
        rotulo: enquete.titulo,
        detalhe: descricaoDoFechamento(enquete.fechaEm, agora),
        href: `/disponibilidade/${enquete.id}`,
      })),
      fila: filaDasEnquetes(fechando, agora),
    },
  ];
}
