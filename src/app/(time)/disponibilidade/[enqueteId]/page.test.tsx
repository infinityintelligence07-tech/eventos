import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { CabecalhoDaEnqueteSemEventos } from "./_componentes/sem-eventos";

describe("enquete do time sem evento ativo", () => {
  it("o cabeçalho fica só com o prazo e o chip, sem a conta de quem respondeu", () => {
    const html = renderToStaticMarkup(
      createElement(CabecalhoDaEnqueteSemEventos, {
        titulo: "Novembro",
        situacao: "ABERTA",
        descricaoDoFechamento: "Fecha em 03/11 às 23:59",
      }),
    );
    expect(html).toContain("Fecha em 03/11 às 23:59");
    expect(html).toContain("Aberta");
    expect(html).toContain("Novembro");
    expect(html).not.toContain("pessoas responderam");
    expect(html).not.toContain("0 de");
  });
});
