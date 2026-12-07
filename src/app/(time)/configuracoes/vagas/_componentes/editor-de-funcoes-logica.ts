/** Título da confirmação antes de gravar o desligamento. */
export function tituloDaConfirmacao(sigla: string, nomes: readonly string[], nenhumaMarcada: boolean): string {
  if (nenhumaMarcada) return `Nenhuma vaga será gerada para ${sigla}`;
  if (nomes.length === 1) return `Desligar ${nomes[0]} em ${sigla}?`;
  return `Desligar ${nomes.length} funções em ${sigla}?`;
}

/** Várias funções, ou todas: o aviso vai no plural. Com todas desmarcadas, os nomes não entram. */
export const AVISO_AO_DESLIGAR_VARIAS =
  "As vagas destas funções deixam de ser geradas. Vagas já confirmadas ou com gente permanecem na escala.";

export function descricaoDaConfirmacao(nomes: readonly string[], avisoDeUma: string, todas: boolean): string {
  if (todas) return AVISO_AO_DESLIGAR_VARIAS;
  if (nomes.length <= 1) return nomes[0] ? `${nomes[0]}. ${avisoDeUma}` : avisoDeUma;
  return `${nomes.join(", ")}. ${AVISO_AO_DESLIGAR_VARIAS}`;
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
