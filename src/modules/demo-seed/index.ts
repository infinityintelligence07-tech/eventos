export { ACAO_EXECUTADO, ACAO_LIMPO, dadosDaExecucao, dadosDaLimpeza, deveRegistrarAuditoria, OPERADOR, VERSAO_DO_SEED } from "./domain/auditoria";
export {
  COMENTARIO_DE_PRODUCAO,
  comentarioConfere,
  conferirUrl,
  HOSTS_DE_LOOPBACK,
  PAPEL_DO_SEED,
  PAPEL_MARCADOR,
  RecusaDaGuarda,
  REF_DA_PRODUCAO,
  type AlvoDoComando,
  type MotivoDaGuarda,
} from "./domain/guarda";
export { idDemo, NAMESPACE_DEMO, namespaceConferido, PK2_VAZIO, uuidV5 } from "./domain/ids";
export { ESTADOS_DE_VOO, montarPlano, type AlvoDoSeed, type FaseDoAlvo, type PlanoDoSeed } from "./domain/plano";
export { desvioDaPremissa, DIAS_DE_USUARIO_RECENTE, type PremissaLida } from "./domain/premissa";
