export const AJUDA_DO_PUBLICO =
  "Vem do IAM Control (o maior entre a meta e os inscritos ativos). Corrija se souber de um número melhor. Muda a sugestão de líderes.";

export const AJUDA_DO_PUBLICO_MANUAL =
  "A sincronização preenche com o maior entre a meta e os inscritos ativos. Se você corrigir, o número fica o que você informou e deixa de atualizar sozinho. Muda a sugestão de líderes.";

/** MANUAL explica que o número deixa de atualizar sozinho. META e INSCRITOS mantêm a ajuda de hoje. */
export function ajudaDaExpectativa(publicoOrigem: string | null): string {
  return publicoOrigem === "MANUAL" ? AJUDA_DO_PUBLICO_MANUAL : AJUDA_DO_PUBLICO;
}
