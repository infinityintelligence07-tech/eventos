import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SegmentosEmLinha } from "../estados";

const DICA = "Quem está em duas funções preenche as duas vagas e conta uma vez no total de pessoas.";

function html(segmentos: string[], dica?: string): string {
  return renderToStaticMarkup(createElement(SegmentosEmLinha, { segmentos, dica }));
}

describe("segmentos em linha", () => {
  it("deixa o ponto no fim do segmento anterior e um espaço quebrável entre eles", () => {
    const marcado = html(["5 pessoas", "11 de 23 vagas"], DICA);
    expect(marcado).toContain('class="whitespace-nowrap">5 pessoas ·</span> <span class="whitespace-nowrap">11 de 23 vagas</span>');
    expect(marcado).not.toContain("whitespace-nowrap\"> ·");
    expect(marcado).toContain(`title="${DICA}"`);
    expect(marcado).toContain('class="sr-only"');
    expect(marcado).toContain("aria-describedby=");
    expect(marcado).toContain(`>${DICA}</span>`);
    expect(marcado).not.toContain("tabindex");
  });

  it("sem dica não descreve nada para o leitor de tela", () => {
    const marcado = html(["2 de avião"]);
    expect(marcado).toContain('class="whitespace-nowrap">2 de avião</span>');
    expect(marcado).not.toContain("title=");
    expect(marcado).not.toContain("aria-describedby");
    expect(marcado).not.toContain("sr-only");
  });
});
