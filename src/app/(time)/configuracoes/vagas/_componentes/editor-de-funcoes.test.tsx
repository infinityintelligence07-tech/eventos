import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../../_componentes/ui/acao", () => ({
  useAcao: () => ({ estado: { ok: true }, despachar: () => undefined, pendente: false }),
}));

import { EditorDeFuncoes, ListaDeFuncoesDoTipo } from "./editor-de-funcoes";

describe("editor de funções do tipo", () => {
  it("o botão tem o nome do tipo, a altura dos outros e a lista com legenda", () => {
    const html = renderToStaticMarkup(
      createElement(EditorDeFuncoes, {
        tipoEventoId: "tipo-1",
        nomeDoTipo: "ASM",
        sigla: "ASM",
        habilitadas: ["DJ"],
        funcoes: [
          { codigo: "DJ", nome: "DJ" },
          { codigo: "STAFF", nome: "Staff" },
        ],
        avisoAoDesligar: "A vaga confirmada permanece.",
        idDoAviso: "sem-funcao-ASM",
      }),
    );
    expect(html).toContain('aria-label="Funções habilitadas de ASM"');
    expect(html).toContain("h-10");
    expect(html).toContain('aria-describedby="sem-funcao-ASM"');
    expect(html).toContain("Salvar funções");
  });

  it("a lista tem legenda, linha alta e foco no primeiro checkbox", () => {
    const html = renderToStaticMarkup(
      createElement(ListaDeFuncoesDoTipo, {
        sigla: "ASM",
        funcoes: [
          { codigo: "DJ", nome: "DJ" },
          { codigo: "STAFF", nome: "Staff" },
        ],
        marcadas: new Set(["DJ"]),
        aoAlternar: () => undefined,
      }),
    );
    expect(html).toContain("Funções que geram vaga em ASM");
    expect(html).toContain("sr-only");
    expect(html).toContain("min-h-6");
    expect(html).toContain("py-1");
    expect(html).toContain("autofocus");
  });
});
