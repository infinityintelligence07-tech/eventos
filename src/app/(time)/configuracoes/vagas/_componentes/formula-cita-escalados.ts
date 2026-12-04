/** Mesma regra de `formulaCitaEscalados`, sem carregar o módulo da escala no navegador. */
export function formulaCitaEscaladosNaTela(formula: string): boolean {
  return /(?:^|[^A-Za-z0-9_])escalados_[A-Z0-9_]{2,30}(?![A-Za-z0-9_])/.test(formula);
}
