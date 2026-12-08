import { createHash } from "node:crypto";

export const VERSAO_DO_SEED = "demo-seed:v1";
export const OPERADOR = "DevOps agent";
export const ACAO_EXECUTADO = "SEED_DEMO_EXECUTADO";
export const ACAO_LIMPO = "SEED_DEMO_LIMPO";

/** Citação literal da decisão do usuário, registrada pelo gerente. Opção A. */
export const APROVACAO_DO_USUARIO =
  'Decisão do usuário: "nao existe dado real, o que tem hoje é tudo inventado tambem" e "Nem a SDC nem o GH usam essa base de verdade hoje". Opção A: enriquecer as pessoas e os eventos existentes.';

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
}): Record<string, unknown> {
  return {
    versao: VERSAO_DO_SEED,
    operador: OPERADOR,
    execucao: entrada.execucao,
    contagens: entrada.contagens,
    manifesto_sha256: entrada.manifestoSha256,
    precheck: entrada.precheck,
    ...sessao(entrada.contexto),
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
