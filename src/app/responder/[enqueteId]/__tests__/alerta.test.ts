import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MENSAGEM_DE_EVENTO_CANCELADO } from "@/modules/disponibilidade";

import { AlertaParaRecarregar, ROTULO_RECARREGAR } from "../_componentes/alerta-para-recarregar";
import { SemEventosParaResponder, TEXTO_SEM_EVENTOS, TITULO_SEM_EVENTOS } from "../_componentes/sem-eventos";

describe("enquete sem evento ativo", () => {
  it("o staff vê o estado vazio, sem formulário e sem botão de enviar", () => {
    const html = renderToStaticMarkup(createElement(SemEventosParaResponder));
    expect(html).toContain(TITULO_SEM_EVENTOS);
    expect(html).toContain(TEXTO_SEM_EVENTOS);
    expect(html).not.toContain("Enviar minha resposta");
    expect(html).not.toContain("Em quais destes eventos");
  });
});

describe("alerta da recusa", () => {
  it("mostra a mensagem, o botão de recarregar e manda o foco para ele", () => {
    const html = renderToStaticMarkup(createElement(AlertaParaRecarregar, { mensagem: MENSAGEM_DE_EVENTO_CANCELADO }));
    expect(html).toContain('role="alert"');
    expect(html).toContain(MENSAGEM_DE_EVENTO_CANCELADO);
    expect(html).toContain(ROTULO_RECARREGAR);
    expect(html).toMatch(/<button[^>]*autofocus[^>]*>/);
    expect(html).not.toContain("Tudo certo, sua resposta foi gravada!");
  });
});
