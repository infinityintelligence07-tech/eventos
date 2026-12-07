/**
 * Regras da seção recolhível (secao-recolhivel.tsx) sem React nem DOM.
 * O projeto testa em node: o estado, os atributos e as teclas do botão ficam aqui.
 */

/** Históricos começam fechados. O componente usa este valor no estado inicial para o servidor e o cliente coincidirem. */
export const COMECA_ABERTO = false;

export function alternarAberto(aberto: boolean): boolean {
  return !aberto;
}

/**
 * Enter e Espaço ativam um `<button>` nativo (o navegador dispara o clique e o Espaço não rola a página).
 * "Spacebar" é o nome antigo da tecla. O componente não trata a tecla de novo: o clique já alterna.
 */
export function teclaAtivaOBotao(tecla: string): boolean {
  return tecla === "Enter" || tecla === " " || tecla === "Spacebar";
}

export function idDoTitulo(id: string): string {
  return `${id}-titulo`;
}

export function idDoPainel(id: string): string {
  return `${id}-painel`;
}

export function atributosDoGatilho(id: string, aberto: boolean): {
  type: "button";
  "aria-expanded": boolean;
  "aria-controls": string;
} {
  return {
    type: "button",
    "aria-expanded": aberto,
    "aria-controls": idDoPainel(id),
  };
}

/** Recolhido, o painel leva `hidden`: sai da tela e da árvore de acessibilidade (links de dentro não recebem foco). */
export function painelEstaOculto(aberto: boolean): boolean {
  return !aberto;
}

/** "Histórico (3)", no mesmo padrão de "Disseram que não podem (N)". O número entra no nome do botão, em pt-BR. */
export function tituloComContagem(rotulo: string, quantidade: number): string {
  return `${rotulo} (${quantidade.toLocaleString("pt-BR")})`;
}

/**
 * Vigências que sobram depois de tirar a atual e a próxima.
 * Quem é a atual e quem é a próxima já veio da tela (`vigenciaNaData` e `proxima` de `listarRegrasDeCusto`).
 * Criar um valor novo não desativa o anterior: a conta não olha `ativo`.
 */
export function valoresAnteriores<T extends { vigenteDesde: string }>(
  vigencias: T[],
  excluir: { atual: string; proxima: string | null },
): T[] {
  return vigencias.filter((vigencia) => vigencia.vigenteDesde !== excluir.atual && vigencia.vigenteDesde !== excluir.proxima);
}

/** "Valor atual: R$ 80,00 desde 01/12/2026". Texto e data já formatados (dinheiro e dataCompleta). */
export function textoDoValorAtual(texto: string, desde: string): string {
  return `Valor atual: ${texto} desde ${desde}`;
}

/** "Próximo valor: R$ 90,00 a partir de 01/03/2027". */
export function textoDoProximoValor(texto: string, aPartirDe: string): string {
  return `Próximo valor: ${texto} a partir de ${aPartirDe}`;
}

type AparenciaDoGatilho = "solta" | "cartao";

/**
 * Sem `outline-none`. O anel do painel (`[data-ds] :focus-visible`) e este contorno ficam visíveis no teclado
 * (WCAG 2.4.7). O clique do mouse não desenha o anel (`:focus-visible`).
 * No cartão o título não leva `px-1`: o cartão já tem `p-5` e o texto alinha com os outros.
 */
export function classeDoGatilho(aparencia: AparenciaDoGatilho): string {
  const base =
    "flex w-full min-h-[var(--ds-hit-min)] cursor-pointer items-center justify-between gap-2 rounded-[var(--ds-radius-sm)] border-0 bg-transparent text-left font-[inherit] text-inherit hover:bg-[var(--ds-fill-4)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ds-focus)]";
  switch (aparencia) {
    case "solta":
      return `${base} px-1`;
    case "cartao":
      return base;
    default: {
      const nunca: never = aparencia;
      return nunca;
    }
  }
}
