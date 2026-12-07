/** Título da confirmação antes de gravar o desligamento. */
export function tituloDaConfirmacao(sigla: string, nomes: readonly string[], nenhumaMarcada: boolean): string {
  if (nenhumaMarcada) return `Nenhuma vaga será gerada para ${sigla}`;
  if (nomes.length === 1) return `Desligar ${nomes[0]} em ${sigla}?`;
  return `Desligar ${nomes.length} funções em ${sigla}?`;
}

/** A lista dos nomes que saem, e o aviso de que vaga confirmada ou com gente permanece. */
export function descricaoDaConfirmacao(nomes: readonly string[], aviso: string): string {
  if (nomes.length === 0) return aviso;
  return `${nomes.join(", ")}. ${aviso}`;
}

export function nomesDesligados(
  habilitadas: readonly string[],
  selecionados: ReadonlySet<string>,
  funcoes: readonly { codigo: string; nome: string }[],
): string[] {
  const nomes = new Map(funcoes.map((funcao) => [funcao.codigo, funcao.nome]));
  return habilitadas.filter((codigo) => !selecionados.has(codigo)).map((codigo) => nomes.get(codigo) ?? codigo);
}

export function conjuntoMudou(habilitadas: readonly string[], marcadas: ReadonlySet<string>, ativas: ReadonlySet<string>): boolean {
  const antes = habilitadas.filter((codigo) => ativas.has(codigo));
  if (antes.length !== marcadas.size) return true;
  return antes.some((codigo) => !marcadas.has(codigo));
}
