// Público e fila editáveis no Resumo do evento (docs/08 §5). A fila existe no Confronto e em todo
// tipo cuja regra de vagas calcula alguma função por ela: sem o campo, a etapa Vagas ficaria sem saída.
// Nos outros tipos o valor gravado não muda.

export const SIGLA_CONFRONTO = "CONF";

export function usaFila(tipoSigla: string | null, regraPedeFila = false): boolean {
  return tipoSigla === SIGLA_CONFRONTO || regraPedeFila;
}

export function dadosEditados(
  tipoSigla: string | null,
  atual: { pessoasNaFila: number | null; regraPedeFila?: boolean },
  entrada: { expectativaPublico: number | null; pessoasNaFila: number | null },
): { expectativaPublico: number | null; pessoasNaFila: number | null } {
  return { expectativaPublico: entrada.expectativaPublico, pessoasNaFila: usaFila(tipoSigla, atual.regraPedeFila) ? entrada.pessoasNaFila : atual.pessoasNaFila };
}
