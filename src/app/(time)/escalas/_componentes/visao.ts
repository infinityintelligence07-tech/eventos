// As duas formas de ver os mesmos eventos na lista de Escalas (docs/08 §6.1): em blocos ou em lista.
// A escolha fica num cookie só de preferência, para a página já sair do servidor na visão certa (sem piscar).

export const VISOES = ["blocos", "lista"] as const;
export type Visao = (typeof VISOES)[number];

export const VISAO_PADRAO: Visao = "blocos";
export const COOKIE_DA_VISAO = "escalas_visao";

/** Valor do cookie já conferido: qualquer coisa fora da lista cai na visão padrão. */
export function visaoEscolhida(valor: string | undefined): Visao {
  return VISOES.find((visao) => visao === valor) ?? VISAO_PADRAO;
}
