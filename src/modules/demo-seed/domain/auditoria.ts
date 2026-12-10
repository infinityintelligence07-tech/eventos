import { createHash } from "node:crypto";

export const VERSAO_DO_SEED = "demo-seed:v2";
export const OPERADOR = "DevOps agent";
export const ACAO_EXECUTADO = "SEED_DEMO_EXECUTADO";
export const ACAO_LIMPO = "SEED_DEMO_LIMPO";

/** Citações literais das decisões do usuário. O gate de pessoas_com_iam continua falhando fechado. */
export const APROVACAO_DO_USUARIO =
  'Decisão do usuário: "nao existe dado real, o que tem hoje é tudo inventado tambem" e "Nem a SDC nem o GH usam essa base de verdade hoje". "Não vieram do sync". "Autorizo o GRANT só de contagem em core e sensivel junto com a 0030, com .down". Opção A: enriquecer as pessoas e os eventos existentes. O gate aborta se pessoas_com_iam > 0.';

export type ContextoDaAuditoria = {
  sessionUser: string;
  applicationName: string;
  /** Host da URL, sem usuário e sem senha. */
  host: string;
  /** SHA-256 da ref confirmada. Nulo no modo local. */
  refSha256: string | null;
};

export function hashDaRef(ref: string): string {
  return createHash("sha256").update(ref, "utf8").digest("hex");
}

export function deveRegistrarAuditoria(linhasAfetadas: number): boolean {
  return linhasAfetadas > 0;
}

function sessao(contexto: ContextoDaAuditoria): Record<string, unknown> {
  return {
    session_user: contexto.sessionUser,
    application_name: contexto.applicationName,
    host: contexto.host,
    ref_sha256: contexto.refSha256,
    aprovacao: APROVACAO_DO_USUARIO,
  };
}

export function dadosDaExecucao(entrada: {
  execucao: string;
  contagens: Record<string, number>;
  manifestoSha256: string;
  precheck: unknown;
  contexto: ContextoDaAuditoria;
  /** Presente só com `--aceitar-pessoas-iam`. O texto é o da execução. */
  aceite?: { n: number; aprovacao: string; mensagensEnviadas?: number; registroUsuario?: number } | null;
  /** Contagem lida dentro da transação, depois do LOCK. */
  pessoasComIam?: number;
  /** Opção B: as duas contagens lidas dentro da transação, depois do LOCK. */
  mensagensEnviadasForaDoSeed?: number;
  registroUsuarioRecente?: number;
  /** O mesmo uuid do COMMENT ON ROLE. */
  ator?: string;
  /** A "data de hoje" da demonstração e o começo do histórico (instantes ISO). */
  hojeDaDemo?: string;
  desdeDaDemo?: string;
}): Record<string, unknown> {
  const base = {
    versao: VERSAO_DO_SEED,
    operador: OPERADOR,
    execucao: entrada.execucao,
    contagens: entrada.contagens,
    manifesto_sha256: entrada.manifestoSha256,
    precheck: entrada.precheck,
    ...sessao(entrada.contexto),
    pessoas_com_iam: entrada.pessoasComIam ?? null,
    ator: entrada.ator ?? null,
    hoje_da_demo: entrada.hojeDaDemo ?? null,
    desde_da_demo: entrada.desdeDaDemo ?? null,
  };
  if (!entrada.aceite) return base;
  const testes: Record<string, unknown> = {};
  if (entrada.aceite.mensagensEnviadas !== undefined) {
    testes.aceitar_mensagens_enviadas = entrada.aceite.mensagensEnviadas;
    testes.mensagens_enviadas_fora_do_seed = entrada.mensagensEnviadasForaDoSeed ?? null;
  }
  if (entrada.aceite.registroUsuario !== undefined) {
    testes.aceitar_registro_usuario = entrada.aceite.registroUsuario;
    testes.registro_usuario_recente = entrada.registroUsuarioRecente ?? null;
  }
  return {
    ...base,
    aceitar_pessoas_iam: entrada.aceite.n,
    ...testes,
    aprovacao: `${APROVACAO_DO_USUARIO} ${entrada.aceite.aprovacao}`,
  };
}

export function dadosDaLimpeza(entrada: {
  execucao: string;
  removidos: Record<string, number>;
  execucoesRemovidas: string[];
  contexto: ContextoDaAuditoria;
}): Record<string, unknown> {
  return {
    versao: VERSAO_DO_SEED,
    operador: OPERADOR,
    execucao: entrada.execucao,
    removidos: entrada.removidos,
    execucoes: entrada.execucoesRemovidas,
    ...sessao(entrada.contexto),
  };
}
