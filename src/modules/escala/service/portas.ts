import type { StatusConvocacao, StatusEscala } from "../domain/convite";
import type { Deslocamento } from "../domain/schemas";
import type { PrazosDasTrilhas, StatusDaTrilha, TipoDaTrilha } from "../domain/trilha";

// O que a montagem, a aprovação e a resposta do staff precisam do banco. Tudo roda no executor da transação
// do fluxo; as leituras "travar…" usam FOR UPDATE. Ordem das travas: evento → linha → convocação.

export type EventoTravado = {
  id: string;
  codigo: string | null;
  status: string;
  statusEscala: StatusEscala;
  /** Masterclass não passa pela aprovação da líder. */
  masterclass: boolean;
  regraVagas: unknown;
  /** Códigos habilitados no tipo. Ausente enquanto a consulta não lê a coluna. */
  funcoesHabilitadas?: readonly string[];
  /** Quantidade gravada no evento. Não muda quando Treinador sai do tipo. */
  vagasTreinador?: number | null;
  expectativaPublico: number | null;
  pessoasNaFila: number | null;
  /** AAAA-MM-DD no fuso de São Paulo. */
  dataInicio: string;
  dataFim: string;
};

export type LinhaTravada = {
  id: string;
  eventoId: string;
  funcaoId: string | null;
  funcao: string | null;
  nomeDaFuncao: string;
  data: string;
  quantidade: number;
  origem: "REGRA" | "MANUAL";
  confirmada: boolean;
  ativas: number;
  /** Pessoas ativas nesta função. A consulta das linhas já traz; o total distinto sai daqui. */
  pessoaIds: readonly string[];
  /** Pessoas aceitas nesta função. O desconto de Staff só lê daqui, na mesma consulta. */
  aceitaIds: readonly string[];
};

export type ConvocacaoTravada = {
  id: string;
  escalaId: string;
  eventoId: string;
  pessoaId: string;
  nome: string;
  status: StatusConvocacao;
  principal: boolean;
  /** Já soube que está na escala: recebeu alguma copy ou tem resposta registrada. */
  avisada: boolean;
};

/**
 * A principal da pessoa no evento mudou de convocação. Quem guarda dados por convocação fora da escala (quarto,
 * pedido de voo, solicitação de custo) leva esses dados para a nova. Chamado antes de a antiga sair.
 */
export type AoTrocarPrincipal = (troca: { de: string; para: string }) => Promise<void>;

export type EntradaDoHistorico = {
  entidade: "ESCALA_DO_EVENTO" | "TRILHA_ESCALA" | "CONVOCACAO" | "VAGA";
  entidadeId: string;
  eventoId: string;
  acao: string;
  statusDe?: string | null;
  statusPara?: string | null;
  comentario?: string | null;
  emNomeDePessoaId?: string | null;
  usuarioId: string;
  dados?: Record<string, unknown>;
};

export type RepositorioMontagem = {
  travarEvento(eventoId: string): Promise<EventoTravado | null>;
  /** SEM_ESCALA → RASCUNHO na primeira mudança (compare-and-set; sem efeito em outro status). */
  comecarRascunho(eventoId: string, instante: Date): Promise<void>;
  travarLinha(escalaId: string): Promise<LinhaTravada | null>;
  linhasDoEvento(eventoId: string): Promise<LinhaTravada[]>;
  /** `confirmadaPor` nulo desfaz a confirmação. */
  definirVagas(escalaId: string, entrada: { quantidade: number; confirmadaPor: string | null; instante: Date }): Promise<void>;
  funcaoPorCodigo(codigo: string): Promise<{ id: string; codigo: string; nome: string } | null>;
  funcaoPorId(funcaoId: string): Promise<{ id: string; codigo: string; nome: string } | null>;
  inserirLinha(entrada: {
    eventoId: string;
    funcaoId: string;
    data: string;
    quantidade: number;
    origem: "REGRA" | "MANUAL";
    confirmadaPor: string;
    instante: Date;
  }): Promise<string>;
  apagarLinha(escalaId: string, instante: Date): Promise<void>;
  /** Pessoa com perfil de staff (pessoa_evento) e ativa no cadastro. */
  pessoaEscalavel(pessoaId: string): Promise<{ nome: string } | null>;
  convocacaoNaLinha(escalaId: string, pessoaId: string): Promise<{ id: string; status: StatusConvocacao } | null>;
  ativaEmOutraLinhaDoEvento(eventoId: string, escalaId: string, pessoaId: string): Promise<boolean>;
  /** Códigos (ou nomes) dos outros eventos com datas sobrepostas onde a pessoa está ativa. */
  conflitosDeAgenda(eventoId: string, pessoaId: string): Promise<string[]>;
  /** `principal`: falso quando a pessoa já tem outra função ativa neste evento. */
  inserirConvocacao(entrada: { escalaId: string; pessoaId: string; usuarioId: string; sugestaoScore: number | null; principal: boolean; instante: Date }): Promise<string>;
  /** O deslocamento da pessoa no evento (o da convocação principal ativa). Nulo: a pessoa não está na escala do evento. */
  deslocamentoDaPessoa(eventoId: string, pessoaId: string): Promise<{ deslocamento: Deslocamento | null } | null>;
  /** CANCELADA/RECUSADA → ACEITA na mesma linha (limpa convite e resposta). false = o status mudou. */
  reativarConvocacao(
    convocacaoId: string,
    entrada: { de: StatusConvocacao; usuarioId: string; sugestaoScore: number | null; principal: boolean; instante: Date },
  ): Promise<boolean>;
  travarConvocacao(convocacaoId: string): Promise<ConvocacaoTravada | null>;
  /** A convocação ativa mais antiga da pessoa no evento, fora a informada (quem herda a principal). */
  outraAtivaMaisAntiga(eventoId: string, pessoaId: string, excetoConvocacaoId: string): Promise<string | null>;
  /** A convocação principal ativa da pessoa no evento. */
  principalDaPessoa(eventoId: string, pessoaId: string): Promise<string | null>;
  /** `para` vira a principal e recebe deslocamento, carona, hotel, distância e tempo de `de`, que deixa de ser. */
  passarPrincipal(de: string, para: string, instante: Date): Promise<void>;
  apagarConvocacao(convocacaoId: string, de: StatusConvocacao): Promise<boolean>;
  mudarConvocacao(
    convocacaoId: string,
    entrada: { de: StatusConvocacao; para: StatusConvocacao; instante: Date; resposta?: { motivoRecusa: string | null; registradoPor: string } },
  ): Promise<boolean>;
  /** Grava só os campos informados (deslocamento, montagem, hotel). */
  atualizarConvocacao(
    convocacaoId: string,
    campos: { deslocamento?: Deslocamento | null; montagem?: boolean; precisaHotel?: boolean },
    instante: Date,
  ): Promise<void>;
  /**
   * A pessoa desta convocação ocupa um quarto no evento e a escala é a ÚNICA origem do hotel dela (sem pedido de voo
   * "também precisa de hotel" nem acréscimo direto na Hospedagem). Só leitura: o quarto é da logística.
   */
  noQuartoSoPelaEscala(convocacaoId: string): Promise<boolean>;
  /** Compare-and-set do status. `aprovacao` grava aprovado_por/em; `limparAprovacao` zera os dois. */
  mudarStatusDaEscala(
    eventoId: string,
    entrada: { de: StatusEscala; para: StatusEscala; instante: Date; aprovacao?: { por: string | null; em: Date }; limparAprovacao?: boolean },
  ): Promise<boolean>;
  /**
   * Muda as trilhas pedidas (docs/07 §4.9 e §4.10), criando as que faltam. Devolve cada trilha mudada com o status que
   * tinha antes. `enviadaPor`/`aprovadaPor` gravam quem e quando; `limparAprovacao` zera a aprovação.
   */
  mudarTrilhas(
    eventoId: string,
    entrada: { tipos: readonly TipoDaTrilha[]; status: StatusDaTrilha; instante: Date; enviadaPor?: string; aprovadaPor?: string; limparAprovacao?: boolean },
  ): Promise<{ id: string; tipo: TipoDaTrilha; statusAnterior: StatusDaTrilha }[]>;
  /** As duas trilhas do evento; quem não tem linha está EM_MONTAGEM. */
  trilhasDoEvento(eventoId: string): Promise<{ tipo: TipoDaTrilha; status: StatusDaTrilha; aprovadaEm: Date | null; aprovadaPor: string | null }[]>;
  /** Pessoas da escala por trilha (convocação principal ativa); `semClassificacao`: sem deslocamento informado. */
  pessoasPorTrilha(eventoId: string): Promise<Record<TipoDaTrilha, number> & { semClassificacao: number }>;
  /** Os dias dos marcos das trilhas (eventos.configuracao, com o padrão no que faltar). */
  prazosDasTrilhas(): Promise<PrazosDasTrilhas>;
  registrar(entrada: EntradaDoHistorico): Promise<void>;
};
