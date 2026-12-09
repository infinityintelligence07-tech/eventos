export {
  ACAO_EXECUTADO,
  ACAO_LIMPO,
  APROVACAO_DO_USUARIO,
  type ContextoDaAuditoria,
  dadosDaExecucao,
  dadosDaLimpeza,
  deveRegistrarAuditoria,
  hashDaRef,
  OPERADOR,
  VERSAO_DO_SEED,
} from "./domain/auditoria";
export {
  COMENTARIO_DE_PRODUCAO,
  comentarioConfere,
  conferirUrl,
  endpointDeProducao,
  HOSTS_DE_LOOPBACK,
  marcadorLocalConfere,
  PAPEL_DO_SEED,
  PAPEL_MARCADOR,
  RecusaDaGuarda,
  sessaoDeProducaoConfere,
  type AlvoDoComando,
  type EndpointDeProducao,
  type MotivoDaGuarda,
} from "./domain/guarda";
export { idDemo, NAMESPACE_DEMO, namespaceConferido, PK2_VAZIO, uuidV5 } from "./domain/ids";
export { ESTADOS_DE_VOO, montarPlano, type AlvoDoSeed, type FaseDoAlvo, type PlanoDoSeed } from "./domain/plano";
export {
  aceiteDaExecucao,
  aceiteDosArgumentos,
  conferirAceiteNumerico,
  desvioDaPremissa,
  DIAS_DE_USUARIO_RECENTE,
  interpretarAceite,
  type AceiteDePessoasIam,
  type AceiteDeTestes,
  type PremissaLida,
} from "./domain/premissa";
