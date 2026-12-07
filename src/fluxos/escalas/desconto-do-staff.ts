import { listarEmPortugues } from "@/modules/comunicacao";

/** "Descontou 1 pessoa já escalada como DJ e Fotógrafo. A sugestão não fica abaixo de 0." */
export function textoDoDescontoDoApoio(pessoas: number, nomes: readonly string[]): string | null {
  if (pessoas <= 0 || nomes.length === 0) return null;
  const quantidade = pessoas.toLocaleString("pt-BR");
  const pessoa = pessoas === 1 ? "pessoa já escalada" : "pessoas já escaladas";
  return `Descontou ${quantidade} ${pessoa} como ${listarEmPortugues([...nomes])}. A sugestão não fica abaixo de 0.`;
}
