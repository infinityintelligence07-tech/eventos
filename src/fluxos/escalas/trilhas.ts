import { bancoParaLeitura } from "@/fluxos/_base";
import {
  conclusaoDaEtapa,
  criarConsultaDaEscala,
  criarRepositorioTrilhas,
  type DetalheDaTrilha,
  eventoEncerrado,
  marcosDaTrilha,
  type PendenciaDaTrilha,
  type PessoasDaFuncao,
  type PontoDeAtencao,
  pontosDeAtencao,
  type PrazosDasTrilhas,
  type SituacaoDaTrilha,
  situacaoDaTrilha,
  situacaoDePrazo,
  type TipoDaTrilha,
  TIPOS_DE_TRILHA,
  trilhaAplicavel,
  trilhaContaNoEvento,
  trilhaEditavel,
} from "@/modules/escala";
import { dataEmSaoPaulo, somarDias } from "@/modules/eventos";
import { criarRepositorioVoosPrevistos, eventoDeCasa, situacaoDoVooDaPessoa } from "@/modules/logistica";

import { ehUuid } from "./comum";

// Trilhas da escala (docs/07 §4.9 e §4.10): o estado de cada uma no dia, os marcos e a etapa que falta, com o prazo.
// Só leitura. Alimenta a Montar escala (os cartões de prazo e os blocos da equipe) e a Aprovação por trilha.

export type TrilhaDoEvento = SituacaoDaTrilha & {
  /** Quem monta pode pôr e tirar gente desta trilha (em montagem ou não aprovada, com o evento aberto). */
  editavel: boolean;
  enviadaEm: Date | null;
  enviadaPor: string | null;
  aprovadaEm: Date | null;
  aprovadaPor: string | null;
  /** Etapas já feitas: o dia (São Paulo) e se cumpriu o prazo. Nulo enquanto a etapa não foi feita. */
  envio: EtapaFeita | null;
  aprovacao: EtapaFeita | null;
  /** Só com a trilha não aprovada. */
  devolucao: DetalheDaTrilha["devolucao"];
  /** Já foi aprovada e voltou para a montagem ("alterada depois da aprovação"): quem reabriu, quando e por quê. */
  reabertura: DetalheDaTrilha["reabertura"];
};

export type EtapaFeita = { dia: string; noPrazo: boolean; diasDeAtraso: number };

function etapaFeita(quando: Date | null, prazo: string): EtapaFeita | null {
  if (!quando) return null;
  const dia = dataEmSaoPaulo(quando);
  return { dia, ...conclusaoDaEtapa(prazo, dia) };
}

export type TrilhasDoEvento = {
  eventoId: string;
  /** Dia de hoje em São Paulo (AAAA-MM-DD). */
  hoje: string;
  /** Vazio em Masterclass: ela não passa por aprovação e não tem trilha. */
  trilhas: TrilhaDoEvento[];
  /**
   * Pessoas da escala sem deslocamento informado: não dá para saber se vão de avião. Enquanto isso contam na trilha
   * sem voo, e este número é a pendência de classificação.
   */
  semClassificacao: number;
  /** O evento está marcado como "não precisa de voo". */
  semVoo: boolean;
  /** Para sugerir o voo de quem vai de avião: a cidade do evento e o período (AAAA-MM-DD). */
  evento: { cidade: string | null; dataInicio: string; dataFim: string };
  prazos: PrazosDasTrilhas;
};

export async function carregarTrilhasDoEvento(eventoId: string, agora: Date): Promise<TrilhasDoEvento | null> {
  // As telas chamam em paralelo com a leitura que confere o evento: endereço torto volta "não encontrado", não erro.
  if (!ehUuid(eventoId)) return null;
  const repositorio = criarRepositorioTrilhas(await bancoParaLeitura());
  // Tudo junto, numa espera só: esta leitura está no caminho de todas as telas do evento (o passo a passo do topo
  // depende dela). Masterclass não usa as duas últimas; custa uma consulta a mais lá, e nenhuma espera.
  const [evento, prazos, gravadas, pessoas] = await Promise.all([
    repositorio.evento(eventoId),
    repositorio.prazos(),
    repositorio.detalhes(eventoId),
    repositorio.pessoasPorTrilha(eventoId),
  ]);
  if (!evento) return null;
  const hoje = dataEmSaoPaulo(agora);
  const doEvento = { cidade: evento.cidade, dataInicio: evento.dataInicio, dataFim: evento.dataFim };
  if (evento.masterclass) return { eventoId, hoje, trilhas: [], semClassificacao: 0, semVoo: evento.semVoo, evento: doEvento, prazos };

  const encerrado = eventoEncerrado(evento.status);
  const trilhas = TIPOS_DE_TRILHA.map((tipo): TrilhaDoEvento => {
    const gravada = gravadas.find((trilha) => trilha.tipo === tipo);
    const situacao = situacaoDaTrilha({
      tipo,
      status: gravada?.status ?? "EM_MONTAGEM",
      aplicavel: trilhaAplicavel(tipo, { semVoo: evento.semVoo, deCasa: eventoDeCasa(evento.poloCodigo), pessoasDeAviao: pessoas.COM_VOO }),
      pessoas: tipo === "SEM_VOO" ? pessoas.SEM_VOO + pessoas.semClassificacao : pessoas.COM_VOO,
      dataInicio: evento.dataInicio,
      hoje,
      encerrado,
      prazos,
    });
    return {
      ...situacao,
      editavel: !encerrado && trilhaEditavel(situacao.status),
      enviadaEm: gravada?.enviadaEm ?? null,
      enviadaPor: gravada?.enviadaPor ?? null,
      aprovadaEm: gravada?.aprovadaEm ?? null,
      aprovadaPor: gravada?.aprovadaPor ?? null,
      // Enviada vale enquanto a trilha está com a líder ou aprovada; de volta à montagem, a etapa está aberta de novo.
      envio: trilhaEditavel(situacao.status) ? null : etapaFeita(gravada?.enviadaEm ?? null, situacao.marcos.envio),
      aprovacao: situacao.status === "APROVADA" ? etapaFeita(gravada?.aprovadaEm ?? null, situacao.marcos.aprovacao) : null,
      devolucao: gravada?.devolucao ?? null,
      reabertura: gravada?.reabertura ?? null,
    };
  });
  return { eventoId, hoje, trilhas, semClassificacao: pessoas.semClassificacao, semVoo: evento.semVoo, evento: doEvento, prazos };
}

// ---------------------------------------------------------------------------------------------------------------------
// Aprovação por trilha (docs/08 §6.3): cada trilha enviada é um cartão da fila da líder, o prazo mais apertado primeiro.

export type TrilhaParaAprovar = {
  eventoId: string;
  codigo: string | null;
  nome: string;
  dataInicio: string;
  dataFim: string;
  cidade: string | null;
  tipo: TipoDaTrilha;
  enviadaEm: Date | null;
  enviadaPor: string | null;
  /** O envio cumpriu o prazo de quem monta? Nulo quando não há data de envio. */
  envio: { noPrazo: boolean; diasDeAtraso: number } | null;
  /** O prazo da líder para esta trilha. */
  aprovacao: Pick<PendenciaDaTrilha, "prazo" | "dias" | "situacao">;
  /** O prazo de quem monta (AAAA-MM-DD): é para ele que a trilha volta se não for aprovada. */
  prazoDeEnvio: string;
  pessoas: number;
  /** As funções da trilha, a maior primeiro. */
  porFuncao: { funcao: string; pessoas: number }[];
  /** Só na sem voo: gente sem deslocamento informado que vai junto. */
  semClassificacao: number;
  /** Pessoas da trilha marcadas com Hotel. Só informa: pedir a hospedagem à agência continua sendo feito em Hospedagem. */
  hotel: number;
  /** Só na trilha com voo: o que a aprovação manda para a agência. */
  paraAAgencia: ParaAAgencia | null;
  pontosDeAtencao: PontoDeAtencao[];
};

/** O que sai para a agência quando a líder aprova a trilha com voo (docs/07 §4.11). */
export type ParaAAgencia = {
  /** Voos previstos de quem ainda não tem pedido: viram pedido na aprovação. */
  voos: { nome: string; origemCidade: string; destinoCidade: string; dataIda: string; dataVolta: string | null }[];
  /** Quem já tem pedido de voo e continua com ele; `emitidos`: destes, quantos já estão emitidos. */
  jaComPedido: { nomes: string[]; emitidos: number };
  /** Gente de avião sem voo preenchido (só acontece em trilha enviada antes de o voo passar a ser exigido). */
  semDados: string[];
};

export type TrilhaNaoEnviada = {
  eventoId: string;
  codigo: string | null;
  nome: string;
  tipo: TipoDaTrilha;
  /** O prazo de quem monta: atrasado ou vencendo. */
  envio: Pick<PendenciaDaTrilha, "prazo" | "dias" | "situacao">;
  /** Até quando a líder precisa aprovar. */
  prazoDeAprovacao: string;
};

export type AprovacaoPorTrilha = {
  hoje: string;
  paraAprovar: TrilhaParaAprovar[];
  /** Trilhas liberadas, com gente, que ainda não chegaram à líder e já estão com o envio atrasado ou vencendo. */
  naoEnviadas: TrilhaNaoEnviada[];
  numeros: { aguardando: number; atrasadas: number; vencendo: number };
};

const MAXIMO_DE_NAO_ENVIADAS = 20;

function somarPorTrilha(linhas: PessoasDaFuncao[], eventoId: string, tipo: TipoDaTrilha) {
  // Sem deslocamento informado conta na sem voo, como na Montar escala.
  // Cada linha já é gente diferente: a consulta conta a convocação principal. Somar não duplica quem tem duas funções.
  const daTrilha = linhas.filter((linha) => linha.eventoId === eventoId && (linha.tipo === tipo || (tipo === "SEM_VOO" && linha.tipo === null)));
  const porFuncao = new Map<string, number>();
  for (const linha of daTrilha) porFuncao.set(linha.funcao, (porFuncao.get(linha.funcao) ?? 0) + linha.pessoas);
  return {
    pessoas: daTrilha.reduce((soma, linha) => soma + linha.pessoas, 0),
    hotel: daTrilha.reduce((soma, linha) => soma + linha.hotel, 0),
    semClassificacao: tipo === "SEM_VOO" ? linhas.filter((linha) => linha.eventoId === eventoId && linha.tipo === null).reduce((soma, linha) => soma + linha.pessoas, 0) : 0,
    porFuncao: [...porFuncao].map(([funcao, pessoas]) => ({ funcao, pessoas })).sort((a, b) => b.pessoas - a.pessoas || a.funcao.localeCompare(b.funcao, "pt-BR")),
  };
}

export async function carregarAprovacaoPorTrilha(agora: Date): Promise<AprovacaoPorTrilha> {
  const db = await bancoParaLeitura();
  const repositorio = criarRepositorioTrilhas(db);
  const consulta = criarConsultaDaEscala(db);
  const hoje = dataEmSaoPaulo(agora);
  const prazos = await repositorio.prazos();
  const maiorLiberacao = Math.max(...TIPOS_DE_TRILHA.map((tipo) => prazos.marcos[tipo].liberacao));

  const [fila, proximos] = await Promise.all([repositorio.naFila(), repositorio.eventosDoPeriodo({ de: hoje, ate: somarDias(hoje, maiorLiberacao) })]);
  const idsDaFila = [...new Set(fila.map((trilha) => trilha.eventoId))];
  const [pessoas, linhas, situacoes] = await Promise.all([
    repositorio.pessoasPorFuncao([...new Set([...idsDaFila, ...proximos.map((evento) => evento.id)])]),
    consulta.linhasDosEventos(idsDaFila),
    consulta.situacaoParaAtencao(idsDaFila),
  ]);

  const voosPrevistos = criarRepositorioVoosPrevistos(db);
  const paraAAgencia = new Map<string, ParaAAgencia>();
  for (const trilha of fila.filter((item) => item.tipo === "COM_VOO")) {
    const voos = await voosPrevistos.voosDasPessoas(trilha.eventoId, await repositorio.pessoasDeAviao(trilha.eventoId));
    const nomes = await voosPrevistos.nomes(voos.map((voo) => voo.pessoaId));
    const nome = (pessoaId: string) => nomes.get(pessoaId) ?? "pessoa sem nome";
    const porNome = (a: string, b: string) => a.localeCompare(b, "pt-BR");
    const comPedido = voos.filter((voo) => voo.pedidos.length > 0);
    paraAAgencia.set(trilha.eventoId, {
      voos: voos
        .filter((voo) => voo.pedidos.length === 0 && voo.previsto)
        .map((voo) => ({ nome: nome(voo.pessoaId), origemCidade: voo.previsto!.origemCidade, destinoCidade: voo.previsto!.destinoCidade, dataIda: voo.previsto!.dataIda, dataVolta: voo.previsto!.dataVolta }))
        .sort((a, b) => porNome(a.nome, b.nome)),
      jaComPedido: { nomes: comPedido.map((voo) => nome(voo.pessoaId)).sort(porNome), emitidos: comPedido.filter((voo) => situacaoDoVooDaPessoa(voo) === "EMITIDO").length },
      semDados: voos.filter((voo) => situacaoDoVooDaPessoa(voo) === "SEM_DADOS").map((voo) => nome(voo.pessoaId)).sort(porNome),
    });
  }

  const paraAprovar = fila
    .map((trilha): TrilhaParaAprovar => {
      const marcos = marcosDaTrilha(trilha.tipo, trilha.dataInicio, prazos);
      const doEvento = linhas.filter((linha) => linha.eventoId === trilha.eventoId);
      const atencao = situacoes.find((item) => item.eventoId === trilha.eventoId);
      const diasDeAtraso = trilha.enviadaEm ? Math.max(0, -situacaoDePrazo(marcos.envio, dataEmSaoPaulo(trilha.enviadaEm), prazos.diasDeAtencao).dias) : 0;
      return {
        ...trilha,
        ...somarPorTrilha(pessoas, trilha.eventoId, trilha.tipo),
        envio: trilha.enviadaEm ? { noPrazo: diasDeAtraso === 0, diasDeAtraso } : null,
        aprovacao: { prazo: marcos.aprovacao, ...situacaoDePrazo(marcos.aprovacao, hoje, prazos.diasDeAtencao) },
        prazoDeEnvio: marcos.envio,
        paraAAgencia: trilha.tipo === "COM_VOO" ? (paraAAgencia.get(trilha.eventoId) ?? null) : null,
        // As vagas são da escala inteira e ficam com a trilha sem voo (é ela que as completa).
        pontosDeAtencao: pontosDeAtencao({
          vagasAbertas: trilha.tipo === "SEM_VOO" ? doEvento.map((linha) => ({ funcao: linha.nomeDaFuncao, abertas: Math.max(0, linha.quantidade - linha.ativas) })) : [],
          funcoesSemConfirmacao: doEvento.filter((linha) => !linha.confirmada).map((linha) => linha.nomeDaFuncao),
          disseramQueNaoPodem: atencao?.disseramQueNaoPodem ?? 0,
          semRespostaNaEnquete: atencao?.semRespostaNaEnquete ?? 0,
          // Voo sem pedido não é ponto de atenção aqui: é justamente o que a aprovação manda para a agência (`paraAAgencia`,
          // que também lista quem ficou sem o voo preenchido).
          vooSemPedido: 0,
          trainees: atencao?.trainees ?? [],
        }),
      };
    })
    .sort((a, b) => a.aprovacao.prazo.localeCompare(b.aprovacao.prazo) || a.nome.localeCompare(b.nome, "pt-BR"));

  const naoEnviadas = proximos
    .flatMap((evento) =>
      TIPOS_DE_TRILHA.flatMap((tipo): TrilhaNaoEnviada[] => {
        const status = evento.trilhas[tipo];
        const { pessoas: quantas } = somarPorTrilha(pessoas, evento.id, tipo);
        const deAviao = somarPorTrilha(pessoas, evento.id, "COM_VOO").pessoas;
        // Só entra o que vai chegar à líder: trilha com voo vazia é pendência de quem monta, não da aprovação.
        if (!trilhaEditavel(status) || !trilhaContaNoEvento(tipo, status, quantas)) return [];
        const situacao = situacaoDaTrilha({
          tipo,
          status,
          aplicavel: trilhaAplicavel(tipo, { semVoo: evento.semVoo, deCasa: eventoDeCasa(evento.poloCodigo), pessoasDeAviao: deAviao }),
          pessoas: quantas,
          dataInicio: evento.dataInicio,
          hoje,
          prazos,
        });
        if (!situacao.pendencia || situacao.pendencia.situacao === "NO_PRAZO") return [];
        const { prazo, dias, situacao: doPrazo } = situacao.pendencia;
        return [{ eventoId: evento.id, codigo: evento.codigo, nome: evento.nome, tipo, envio: { prazo, dias, situacao: doPrazo }, prazoDeAprovacao: situacao.marcos.aprovacao }];
      }),
    )
    .sort((a, b) => a.prazoDeAprovacao.localeCompare(b.prazoDeAprovacao) || a.nome.localeCompare(b.nome, "pt-BR"))
    .slice(0, MAXIMO_DE_NAO_ENVIADAS);

  return {
    hoje,
    paraAprovar,
    naoEnviadas,
    numeros: {
      aguardando: paraAprovar.length,
      atrasadas: paraAprovar.filter((trilha) => trilha.aprovacao.situacao === "ATRASADO").length,
      vencendo: paraAprovar.filter((trilha) => trilha.aprovacao.situacao === "ATENCAO").length,
    },
  };
}
