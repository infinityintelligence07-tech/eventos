export {
  calcularVagas,
  compilarRegraVagas,
  contarApoioEscalado,
  type ConvocacaoContavel,
  convocacoesContaveisSchema,
  type DadosDoEvento,
  type EscaladosNoEvento,
  escaladosDe,
  formulaCitaEscalados,
  funcoesDoApoioEscalado,
  FUNCOES_DE_APOIO,
  type Pendencia,
  RegraVagasInvalidaError,
  type ResultadoVagas,
  staffDescontaApoio,
  TEXTO_DO_DESCONTO_DE_STAFF,
  TEXTO_SEM_DESCONTO_DE_STAFF,
  totalDeVagas,
  type Vaga,
  VARIAVEIS_DO_EVENTO,
} from "./domain/vagas";
export { DivisaoPorZeroError, FormulaInvalidaError } from "./domain/formula";
export { type LinhaDaRegra, type PlanoVagas, planejarVagas, planoVazio } from "./domain/plano-vagas";
export {
  type EventoParaVagas,
  gerarVagasDoEvento,
  type RepositorioVagas,
  type ResultadoGerarVagas,
  type TransacaoVagas,
} from "./service/gerar-vagas";
export { criarRepositorioVagas, HORARIO_PADRAO } from "./repository/vagas-repository";
export {
  ConvocacaoInativaError,
  ConvocacaoNaoEncontradaError,
  convocacaoAtiva,
  type EquipeDaComunicacao,
  EscalaMudouError,
  EventoNaoEncontradoError,
  podeComunicar,
  type StatusConvocacao,
  type StatusEscala,
  transicaoDaComunicacao,
  transicaoDoConvite,
} from "./domain/convite";
export { concluirComunicacao, registrarConvite, type RepositorioConvite } from "./service/convite";
export { criarRepositorioConvite } from "./repository/convite-repository";

export {
  type AcaoDaEscala,
  aceitaResposta,
  conferirEnvio,
  type ConferenciaDoEnvio,
  escalaEditavel,
  eventoEncerrado,
  type MotivoDaPendencia,
  textoDaPendencia,
  transicaoDaEscala,
} from "./domain/status-escala";
export { type AcaoDaConvocacao, rotuloDaConvocacao, transicaoDaConvocacao } from "./domain/convocacao";
export {
  CHAVE_DIAS_DE_ATENCAO,
  CHAVES_DE_PRAZO,
  CHAVES_DOS_MARCOS,
  conclusaoDaEtapa,
  type AcaoDaTrilha,
  type EstadoDaTrilha,
  type EtapaDaTrilha,
  nomeDaTrilha,
  trilhaDaPessoa,
  trilhaDoDeslocamento,
  trilhaEditavel,
  type MarcosDaTrilha,
  marcosDaTrilha,
  motivoDaTravaDaTrilha,
  type PendenciaDaTrilha,
  PRAZOS_PADRAO,
  type PrazosDasTrilhas,
  type ResponsavelDaEtapa,
  type SituacaoDaTrilha,
  situacaoDaTrilha,
  type SituacaoDePrazo,
  situacaoDePrazo,
  trilhaContaNoEvento,
  type StatusDaTrilha,
  type TipoDaTrilha,
  TIPOS_DE_TRILHA,
  trilhaAplicavel,
} from "./domain/trilha";
export { criarRepositorioTrilhas, type DetalheDaTrilha, type FiltroDasEtapas, type FiltroDoQuadro, type PessoasDaFuncao, type RepositorioTrilhas } from "./repository/trilha-repository";
export {
  type CumprimentoDosPrazos,
  cumprimentoDosPrazos,
  emRisco,
  type EtapaRegistrada,
  etapasDoPeriodo,
  eventoConcluido,
  type EventoDoQuadro,
  faltaAprovar,
  faltaEnviar,
  type GestaoDosEventos,
  gestaoDosEventos,
  liberamEmBreve,
  type MedidaDePrazo,
  etapasDoEventoDoQuadro,
  montarQuadro,
  type NumerosDoOperacional,
  numerosDoOperacional,
  type NumerosDoTatico,
  numerosDoTatico,
  percentualNoPrazo,
  type RecorteDaGestao,
  type RecorteDoOperacional,
  type RecorteDoTatico,
  RECORTES_DA_GESTAO,
  RECORTES_DO_OPERACIONAL,
  RECORTES_DO_TATICO,
  dicaDasPessoasNaTrilha,
  rotuloDoPrazo,
  textoDasPessoasNaTrilha,
  type TrilhaDoQuadro,
  trilhasDoOperacional,
  trilhasDoTatico,
} from "./domain/quadro";
export { type Candidato, type Disponibilidade, type NivelNaFuncao, nivelParaSugestao, ordenarSugestoes, pontuacaoDaSugestao, type Sugestoes } from "./domain/sugestao";
export { type Coordenada, distanciaKm } from "./domain/distancia";
export { contarPessoas, dicaDaContagem, type LinhaDaMontagem, type LinhaResumida, resumoDaBarra, type ResumoDaMontagem, resumoDaMontagem, textoDePessoas } from "./domain/montagem";
export {
  compararFuncoes,
  type FuncaoOrdenavel,
  juntarFuncoes,
  nomesNaOrdem,
  ORDEM_DAS_FUNCOES,
  ordenarContagem,
  ordenarFuncoes,
  ordenarLinhasDaEscala,
} from "./domain/ordem-das-funcoes";
export { type PontoDeAtencao, pontosDeAtencao, type SituacaoParaAtencao } from "./domain/atencao";
export { descreverLinha, type LinhaGuiada, lerRegraGuiada, type ModoDaVaga, regraDasLinhas } from "./domain/regra-guiada";
export {
  ConflitoDeAgendaError,
  EnvioBloqueadoError,
  ErroDaEscala,
  EscalaTravadaError,
  NaoEncontradoError,
  TransicaoInvalidaError,
  VagasEsgotadasError,
} from "./domain/erros";
export {
  adicionarVagaManualSchema,
  alterarVagasSchema,
  aprovarEscalaSchema,
  aprovarTrilhaSchema,
  devolverTrilhaSchema,
  enviarTrilhaSchema,
  reabrirTrilhaSchema,
  atualizarConvocacaoSchema,
  type CampoDaConvocacao,
  CAMPOS_DA_CONVOCACAO,
  confirmarVagasSchema,
  definirVagaDigitadaSchema,
  type Deslocamento,
  DESLOCAMENTOS,
  devolverEscalaSchema,
  enviarParaAprovacaoSchema,
  type MudancaDaConvocacao,
  mudancaDaConvocacao,
  porNaVagaSchema,
  reabrirEscalaSchema,
  recalcularVagasDoTipoSchema,
  registrarRespostaDoStaffSchema,
  removerVagaManualSchema,
  salvarRegraDeVagasSchema,
  tirarDaVagaSchema,
} from "./domain/schemas";
export type { AoTrocarPrincipal, ConvocacaoTravada, EventoTravado, LinhaTravada, RepositorioMontagem } from "./service/portas";
export {
  adicionarVagaManual,
  alterarVagas,
  confirmarVagas,
  atualizarConvocacao,
  definirVagaDigitada,
  porNaVaga,
  removerVagaManual,
  tirarDaVaga,
} from "./service/montar-escala";
export { aprovarEscala, aprovarTrilha, devolverEscala, devolverTrilha, enviarParaAprovacao, enviarTrilha, reabrirEscala, reabrirTrilha } from "./service/aprovacao";
export { registrarRespostaDoStaff } from "./service/resposta-do-staff";
export { criarRepositorioMontagem } from "./repository/montagem-repository";
export {
  type CandidatoDoBanco,
  type ConsultaDaEscala,
  type ConvocacaoDaTela,
  criarConsultaDaEscala,
  type EventoDaLista,
  type EventoDaMontagem,
  type LinhaDaTela,
  type LinhaParaSugestao,
  type RegistroDaEscala,
  type SituacaoDoEventoParaAtencao,
} from "./repository/consulta-repository";
export { criarRepositorioRegras, type RepositorioRegras, type TipoComRegra } from "./repository/regras-repository";
export { andamentoDoEvento, type Etapa, proximoPasso, type ProximoPasso, type SituacaoDaEtapa } from "./domain/andamento";
export {
  type ChaveDaEtapa,
  CHAVES_DAS_ETAPAS,
  type EntradaDasEtapas,
  type EstadoDaEtapa,
  etapaAberta,
  type EtapaDoEvento,
  type EtapasDoEvento,
  etapasDoEvento,
  type FrenteDaEscala,
  type ItemDaEtapa,
  NOME_DA_ETAPA,
} from "./domain/etapas";
