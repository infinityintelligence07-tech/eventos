import { bancoParaLeitura } from "@/fluxos/_base";
import {
  type Candidato,
  type ConvocacaoDaTela,
  convocacaoAtiva,
  contextoDasVagas,
  criarConsultaDaEscala,
  funcoesParaAdicionar,
  descreverLinha,
  distanciaKm,
  escalaEditavel,
  type EventoDaMontagem,
  eventoEncerrado,
  type LinhaDaTela,
  type LinhaResumida,
  lerRegraGuiada,
  nivelParaSugestao,
  ordenarLinhasDaEscala,
  ordenarSugestoes,
  pontosDeAtencao,
  type PontoDeAtencao,
  pontuacaoDaSugestao,
  RegraVagasInvalidaError,
  type RegistroDaEscala,
  resumoDaMontagem,
  type ResumoDaMontagem,
  staffDescontaApoio,
  TEXTO_DO_DESCONTO_DE_STAFF,
  trilhaDaPessoa,
} from "@/modules/escala";
import { somarDias } from "@/modules/eventos";

import { ehUuid } from "./comum";

export type LinhaDaEquipe = LinhaDaTela & LinhaResumida & { convocacoes: ConvocacaoDaTela[] };

export type MontagemDaEscala = {
  evento: EventoDaMontagem;
  resumo: ResumoDaMontagem;
  linhas: LinhaDaEquipe[];
  historico: RegistroDaEscala[];
  ultimaDevolucao: { em: Date; comentario: string | null } | null;
  /** Quem monta pode mexer (SEM_ESCALA, RASCUNHO, DEVOLVIDA e evento não encerrado). */
  editavel: boolean;
  podeReabrir: boolean;
  aguardandoAprovacao: boolean;
  encerrado: boolean;
  pontosDeAtencao: PontoDeAtencao[];
  funcoes: { id: string; codigo: string; nome: string }[];
  dias: string[];
  /** Como a regra calcula cada função ("1 a cada 25 pessoas do público…"), para o "sugerido N". */
  explicacoes: Record<string, string>;
};

function explicacoesDaRegra(regra: unknown, nomeDaFuncao: (codigo: string) => string): Record<string, string> {
  try {
    const desconta = staffDescontaApoio(regra);
    return Object.fromEntries(
      lerRegraGuiada(regra).map((linha) => {
        const texto = descreverLinha(linha, nomeDaFuncao);
        return [linha.funcao, linha.funcao === "STAFF" && desconta ? `${texto}. ${TEXTO_DO_DESCONTO_DE_STAFF}` : texto];
      }),
    );
  } catch (cause: unknown) {
    if (cause instanceof RegraVagasInvalidaError) return {};
    throw cause;
  }
}

function diasDoEvento(inicio: string, fim: string): string[] {
  const dias: string[] = [];
  for (let dia = inicio; dia <= fim && dias.length < 31; dia = somarDias(dia, 1)) dias.push(dia);
  return dias;
}

/** Nulo = evento não encontrado. */
export async function carregarMontagem(eventoId: string): Promise<MontagemDaEscala | null> {
  if (!ehUuid(eventoId)) return null;
  const consulta = criarConsultaDaEscala(await bancoParaLeitura());
  const evento = await consulta.eventoDaMontagem(eventoId);
  if (!evento) return null;

  const [linhasBrutas, convocacoes, historico, funcoes, [atencao]] = await Promise.all([
    consulta.linhasDaTela(eventoId),
    consulta.convocacoesDaTela(eventoId),
    consulta.historicoDaEscala(eventoId),
    consulta.funcoesAtivas(),
    consulta.situacaoParaAtencao([eventoId]),
  ]);
  const linhasDaTela = ordenarLinhasDaEscala(linhasBrutas);

  const nomes = new Map(funcoes.map((funcao) => [funcao.codigo, funcao.nome]));
  const nomeDaFuncao = (codigo: string) => nomes.get(codigo) ?? codigo;
  const resumo = resumoDaMontagem(
    evento.regraVagas,
    { expectativa_publico: evento.expectativaPublico, pessoas_na_fila: evento.pessoasNaFila },
    linhasDaTela,
    nomeDaFuncao,
    contextoDasVagas(evento),
  );
  const linhas = resumo.linhas.map((resumida, indice) => ({
    ...linhasDaTela[indice]!,
    ...resumida,
    convocacoes: convocacoes.filter((convocacao) => convocacao.escalaId === resumida.id),
  }));

  const encerrado = eventoEncerrado(evento.status);
  const devolucao = historico.find((registro) => registro.acao === "DEVOLVIDA");
  return {
    evento,
    resumo,
    linhas,
    historico,
    ultimaDevolucao: evento.statusEscala === "DEVOLVIDA" && devolucao ? { em: devolucao.criadoEm, comentario: devolucao.comentario } : null,
    editavel: !encerrado && escalaEditavel(evento.statusEscala),
    podeReabrir: !encerrado && (evento.statusEscala === "APROVADA" || evento.statusEscala === "COMUNICADA"),
    aguardandoAprovacao: evento.statusEscala === "AGUARDANDO_APROVACAO",
    encerrado,
    pontosDeAtencao: pontosDeAtencao({
      vagasAbertas: linhas.map((linha) => ({ funcao: linha.nomeDaFuncao, abertas: Math.max(0, linha.quantidade - linha.ativas) })),
      funcoesSemConfirmacao: linhas.filter((linha) => !linha.confirmada).map((linha) => linha.nomeDaFuncao),
      disseramQueNaoPodem: atencao?.disseramQueNaoPodem ?? 0,
      semRespostaNaEnquete: atencao?.semRespostaNaEnquete ?? 0,
      vooSemPedido: atencao?.vooSemPedido ?? 0,
      trainees: atencao?.trainees ?? [],
    }),
    funcoes: funcoesParaAdicionar(funcoes, evento.funcoesHabilitadas),
    dias: diasDoEvento(evento.dataInicio, evento.dataFim),
    explicacoes: explicacoesDaRegra(evento.regraVagas, nomeDaFuncao),
  };
}

export type CandidatoSugerido = Candidato & { pontuacao: number; ultimaData: string | null; ultimoEvento: string | null };

export type SugestoesDaVaga = {
  escalaId: string;
  nomeDaFuncao: string;
  /** Cargo do evento (Pai / mãe): qualquer staff pode ocupar, sem habilitação. */
  cargoDoEvento: boolean;
  vagasAbertas: number;
  temEnquete: boolean;
  sugeridos: CandidatoSugerido[];
  naoPodem: CandidatoSugerido[];
};

/** Pessoas para uma vaga, na ordem da sugestão. Nulo = a linha não existe ou não é deste evento. */
export async function sugerirPessoas(eventoId: string, escalaId: string, agora: Date): Promise<SugestoesDaVaga | null> {
  if (!ehUuid(eventoId) || !ehUuid(escalaId)) return null;
  const consulta = criarConsultaDaEscala(await bancoParaLeitura());
  const linha = await consulta.linhaParaSugestao(escalaId);
  if (!linha || linha.eventoId !== eventoId) return null;

  const local = linha.localLat !== null && linha.localLng !== null ? { lat: linha.localLat, lng: linha.localLng } : null;
  const extras = new Map<string, { ultimaData: string | null; ultimoEvento: string | null }>();
  const candidatos = (await consulta.candidatos(linha, agora)).map((doBanco): Candidato => {
    extras.set(doBanco.pessoaId, { ultimaData: doBanco.ultimaData, ultimoEvento: doBanco.ultimoEvento });
    return {
      pessoaId: doBanco.pessoaId,
      nome: doBanco.nome,
      disponibilidade: doBanco.disponivel === null ? "SEM_RESPOSTA" : doBanco.disponivel ? "PODE" : "NAO_PODE",
      nivel: nivelParaSugestao(doBanco.nivel, linha.cargoDoEvento),
      distanciaKm: distanciaKm(doBanco.lat !== null && doBanco.lng !== null ? { lat: doBanco.lat, lng: doBanco.lng } : null, local),
      convocacoesUltimos90Dias: doBanco.convocacoesUltimos90Dias,
      diasDesdeUltima: doBanco.diasDesdeUltima,
      jaNaLinha: doBanco.jaNaLinha,
      funcoesNoEvento: doBanco.funcoesNoEvento,
      conflitos: doBanco.conflitos,
    };
  });
  const completar = (candidato: Candidato): CandidatoSugerido => ({
    ...candidato,
    pontuacao: pontuacaoDaSugestao(candidato),
    ultimaData: extras.get(candidato.pessoaId)?.ultimaData ?? null,
    ultimoEvento: extras.get(candidato.pessoaId)?.ultimoEvento ?? null,
  });
  const { sugeridos, naoPodem } = ordenarSugestoes(candidatos);
  return {
    escalaId,
    nomeDaFuncao: linha.nomeDaFuncao,
    cargoDoEvento: linha.cargoDoEvento,
    vagasAbertas: Math.max(0, linha.quantidade - linha.ativas),
    temEnquete: linha.temEnquete,
    sugeridos: sugeridos.map(completar),
    naoPodem: naoPodem.map(completar),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// A equipe por trilha (docs/08 §6.2): um bloco para quem vai de avião e outro para os demais, cada um por função.

export type GrupoDaTrilha = {
  escalaId: string;
  /** A função (e o dia, em evento com linhas por dia). */
  titulo: string;
  /** Vagas da função ainda sem pessoa. São da escala inteira: aparecem nos dois blocos, para adicionar em qualquer um. */
  abertas: number;
  pessoas: ConvocacaoDaTela[];
};

export type EquipePorTrilha = {
  comVoo: GrupoDaTrilha[];
  semVoo: GrupoDaTrilha[];
  /** Quem saiu da escala (não pode ou removida depois de avisada), por função: só para consulta. */
  sairam: { titulo: string; pessoas: ConvocacaoDaTela[] }[];
};

/**
 * Separa a equipe pelas trilhas. A pessoa fica no bloco do seu deslocamento (o da convocação principal): Avião no com
 * voo; qualquer outro, ou nenhum ainda, no sem voo. O bloco com voo só mostra as funções que têm alguém de avião ou
 * vaga aberta; o sem voo mostra todas.
 */
export function equipePorTrilha(linhas: LinhaDaEquipe[], titulo: (linha: LinhaDaEquipe) => string): EquipePorTrilha {
  const grupos = linhas.map((linha) => {
    const naEscala = linha.convocacoes.filter((pessoa) => convocacaoAtiva(pessoa.status));
    return {
      escalaId: linha.id,
      titulo: titulo(linha),
      abertas: Math.max(0, linha.quantidade - linha.ativas),
      deAviao: naEscala.filter((pessoa) => trilhaDaPessoa(pessoa.deslocamento) === "COM_VOO"),
      demais: naEscala.filter((pessoa) => trilhaDaPessoa(pessoa.deslocamento) === "SEM_VOO"),
      sairam: linha.convocacoes.filter((pessoa) => !convocacaoAtiva(pessoa.status)),
    };
  });
  return {
    comVoo: grupos.filter((grupo) => grupo.deAviao.length > 0 || grupo.abertas > 0).map(({ escalaId, titulo: nome, abertas, deAviao }) => ({ escalaId, titulo: nome, abertas, pessoas: deAviao })),
    semVoo: grupos.map(({ escalaId, titulo: nome, abertas, demais }) => ({ escalaId, titulo: nome, abertas, pessoas: demais })),
    sairam: grupos.filter((grupo) => grupo.sairam.length > 0).map((grupo) => ({ titulo: grupo.titulo, pessoas: grupo.sairam })),
  };
}
