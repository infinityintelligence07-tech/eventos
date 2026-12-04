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

/** "Histórico (3)", no mesmo padrão de "Disseram que não podem (N)". O número entra no nome do botão. */
export function tituloComContagem(rotulo: string, quantidade: number): string {
  return `${rotulo} (${quantidade})`;
}

/** "Valores anteriores": só as vigências que não estão ativas. A lista da página já traz `ativo`. */
export function contagemDeInativas(vigencias: { ativo: boolean }[]): number {
  return vigencias.filter((vigencia) => !vigencia.ativo).length;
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
