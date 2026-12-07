import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EnqueteSemEventos, TEXTO_ENQUETE_CANCELADA, TITULO_ENQUETE_CANCELADA } from "../_componentes/sem-eventos";

describe("enquete com todos os eventos cancelados", () => {
  it("o time só vê o estado vazio e a volta para a lista", () => {
    const html = renderToStaticMarkup(createElement(EnqueteSemEventos));
    expect(html).toContain(TITULO_ENQUETE_CANCELADA);
    expect(html).toContain(TEXTO_ENQUETE_CANCELADA);
    expect(html).toContain("Voltar para a lista");
    expect(html).toContain('href="/disponibilidade"');
    expect(html).not.toContain("Copiar convite");
    expect(html).not.toContain("Pode em todos");
    expect(html).not.toContain("Não pode em nenhum");
    expect(html).not.toContain("Ninguém respondeu ainda");
  });
});