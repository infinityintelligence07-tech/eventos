import type { ChaveDaEtapa } from "@/modules/escala";

// Onde cada etapa da trilha do evento é feita (docs/08 §5.1). As telas continuam nas rotas de sempre; a etapa escolhe
// o que a tela mostra. Sem módulo de servidor aqui: o passo a passo (cliente) usa este arquivo.

export const SLUG_DA_ETAPA: Record<ChaveDaEtapa, string> = {
  VAGAS: "vagas",
  ESCALA_AVIAO: "escala-de-aviao",
  APROVACAO_AVIAO: "aprovacao-do-aviao",
  VOOS: "voos",
  ESCALA: "escala",
  APROVACAO: "aprovacao",
  COMUNICACAO: "comunicacao",
  LOGISTICA: "logistica",
};

const TELA_DA_ETAPA: Record<ChaveDaEtapa, "escala" | "logistica" | "comunicacao"> = {
  VAGAS: "escala",
  ESCALA_AVIAO: "escala",
  APROVACAO_AVIAO: "escala",
  VOOS: "logistica",
  ESCALA: "escala",
  APROVACAO: "escala",
  COMUNICACAO: "comunicacao",
  LOGISTICA: "logistica",
};

/** Em qual tela do evento a etapa é feita. */
export function telaDaEtapa(chave: ChaveDaEtapa): "escala" | "logistica" | "comunicacao" {
  return TELA_DA_ETAPA[chave];
}

export function hrefDaEtapa(eventoId: string, chave: ChaveDaEtapa): string {
  const tela = TELA_DA_ETAPA[chave];
  return tela === "comunicacao" ? `/eventos/${eventoId}/comunicacao` : `/eventos/${eventoId}/${tela}?etapa=${SLUG_DA_ETAPA[chave]}`;
}

/**
 * Para onde vai o endereço da Escala do evento sem `?etapa=`: a primeira etapa aberta (a atual, depois as que andam em
 * paralelo) que é feita nessa tela; nenhuma = a Escala. A tela redireciona para cá, e a lista de Escalas já monta o
 * link assim, para o clique não custar duas idas ao servidor.
 */
export function hrefDaEscalaDoEvento(eventoId: string, abertas: readonly (ChaveDaEtapa | null)[]): string {
  const destaTela = abertas.find((chave): chave is ChaveDaEtapa => chave !== null && TELA_DA_ETAPA[chave] === "escala");
  return hrefDaEtapa(eventoId, destaTela ?? "ESCALA");
}

/** A etapa pedida na URL de uma tela (`?etapa=`), se for uma etapa daquela tela. */
export function etapaDaUrl(tela: "escala" | "logistica" | "comunicacao", slug: string | null | undefined): ChaveDaEtapa | null {
  if (tela === "comunicacao") return "COMUNICACAO";
  const chave = (Object.keys(SLUG_DA_ETAPA) as ChaveDaEtapa[]).find((item) => SLUG_DA_ETAPA[item] === slug);
  return chave && TELA_DA_ETAPA[chave] === tela ? chave : null;
}

/** A tela (último pedaço do caminho do evento) em que o navegador está. */
export function telaDoCaminho(caminho: string): "escala" | "logistica" | "comunicacao" | null {
  const pedaco = caminho.split("/").filter(Boolean).at(-1);
  return pedaco === "escala" || pedaco === "logistica" || pedaco === "comunicacao" ? pedaco : null;
}
