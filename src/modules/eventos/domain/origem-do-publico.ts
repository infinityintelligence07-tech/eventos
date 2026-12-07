// Origem do público (ADR 0002). META e INSCRITOS são da sincronização. A tela só marca MANUAL.

export const ORIGEM_DA_EDICAO_HUMANA = "MANUAL" as const;

export const ORIGENS_DO_PUBLICO = ["META", "INSCRITOS", "MANUAL"] as const;

export type OrigemDoPublico = (typeof ORIGENS_DO_PUBLICO)[number];

export const MENSAGEM_ORIGEM_PROIBIDA = "A edição do público não escolhe a origem.";

/** Valor vindo do formulário. Vazio passa. Qualquer origem enviada pela tela é recusada: o servidor grava MANUAL. */
export function mensagemDeOrigemProibida(valor: unknown): string | null {
  if (valor === undefined || valor === null || valor === "") return null;
  return MENSAGEM_ORIGEM_PROIBIDA;
}

/** A sincronização só deixa registro quando a origem do público muda. Meta sozinha não conta. */
export function deveRegistrarMudancaDeOrigem(antes: string | null, depois: string | null): boolean {
  return antes !== depois;
}

/** MANUAL só entra quando o público informado difere do que a leitura do save já trouxe. A fila sozinha não troca a origem. */
export function origemGravadaPelaTela(
  expectativaAtual: number | null,
  expectativaInformada: number | null,
  origemAtual: string | null,
): string | null {
  return expectativaAtual === expectativaInformada ? origemAtual : ORIGEM_DA_EDICAO_HUMANA;
}
