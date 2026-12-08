export const VERSAO_DO_SEED = "demo-seed:v1";
export const OPERADOR = "DevOps agent";
export const ACAO_EXECUTADO = "SEED_DEMO_EXECUTADO";
export const ACAO_LIMPO = "SEED_DEMO_LIMPO";

export function deveRegistrarAuditoria(linhasAfetadas: number): boolean {
  return linhasAfetadas > 0;
}

export function dadosDaExecucao(entrada: {
  execucao: string;
  contagens: Record<string, number>;
  manifestoSha256: string;
  precheck: unknown;
}): Record<string, unknown> {
  return {
    versao: VERSAO_DO_SEED,
    operador: OPERADOR,
    execucao: entrada.execucao,
    contagens: entrada.contagens,
    manifesto_sha256: entrada.manifestoSha256,
    precheck: entrada.precheck,
  };
}

export function dadosDaLimpeza(entrada: { execucao: string; removidos: Record<string, number> }): Record<string, unknown> {
  return {
    versao: VERSAO_DO_SEED,
    operador: OPERADOR,
    execucao: entrada.execucao,
    removidos: entrada.removidos,
  };
}
