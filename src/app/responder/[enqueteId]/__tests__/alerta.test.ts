import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { MENSAGEM_DE_EVENTO_CANCELADO } from "@/modules/disponibilidade";

import { ErroDoFormulario, MENSAGEM_QUE_RECARREGA, ROTULO_RECARREGAR } from "../_componentes/alerta-para-recarregar";
import { SemEventosParaResponder, TEXTO_SEM_EVENTOS, TITULO_SEM_EVENTOS } from "../_componentes/sem-eventos";

describe("enquete sem evento ativo", () => {
  it("o staff vê o estado vazio, sem formulário e sem botão de enviar", () => {
    const html = renderToStaticMarkup(createElement(SemEventosParaResponder));
    expect(html).toContain(`<h1>${TITULO_SEM_EVENTOS}</h1>`);
    expect(html).toContain('class="login-lead"');
    expect(html).toContain(TEXTO_SEM_EVENTOS);
    expect(html).not.toContain("ds-label");
    expect(html).not.toContain("Enviar minha resposta");
    expect(html).not.toContain("Em quais destes eventos");
  });
});

describe("erro do formulário", () => {
  it("a frase do botão é a mesma que o servidor devolve", () => {
    expect(MENSAGEM_QUE_RECARREGA).toBe(MENSAGEM_DE_EVENTO_CANCELADO);
  });

  it("evento cancelado pede recarregar e leva o foco ao botão", () => {
    const html = renderToStaticMarkup(createElement(ErroDoFormulario, { mensagem: MENSAGEM_DE_EVENTO_CANCELADO }));
    expect(html).toContain('role="alert"');
    expect(html).toContain(MENSAGEM_DE_EVENTO_CANCELADO);
    expect(html).toContain(ROTULO_RECARREGAR);
    expect(html).toMatch(/<button[^>]*autofocus[^>]*>/);
  });

  it("os outros erros ficam no aviso comum, sem recarregar", () => {
    const html = renderToStaticMarkup(createElement(ErroDoFormulario, { mensagem: "Sua sessão terminou. Entre de novo." }));
    expect(html).toContain('<p class="login-error" role="alert">');
    expect(html).toContain("Sua sessão terminou. Entre de novo.");
    expect(html).not.toContain(ROTULO_RECARREGAR);
    expect(html).not.toContain("autofocus");
  });
});
