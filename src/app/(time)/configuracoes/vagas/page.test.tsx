import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AvisoDeFuncoesHabilitadas, TEXTO_NENHUMA_FUNCAO_HABILITADA } from "./_componentes/aviso-de-funcoes";

const funcoes = [
  { codigo: "TREINADOR", nome: "Treinador" },
  { codigo: "DJ", nome: "DJ" },
  { codigo: "STAFF", nome: "Staff" },
];

describe("Configurações › funções habilitadas do tipo", () => {
  it("tipo com lista vazia diz que nenhuma função está habilitada", () => {
    const html = renderToStaticMarkup(createElement(AvisoDeFuncoesHabilitadas, { habilitadas: [], funcoes }));
    expect(html).toContain(TEXTO_NENHUMA_FUNCAO_HABILITADA);
    expect(html).toContain("não são geradas");
    expect(html).not.toContain("Funções habilitadas:");
  });

  it("código inativo na lista também deixa o tipo sem função habilitada", () => {
    const html = renderToStaticMarkup(createElement(AvisoDeFuncoesHabilitadas, { habilitadas: ["PALCO"], funcoes }));
    expect(html).toContain(TEXTO_NENHUMA_FUNCAO_HABILITADA);
  });

  it("mostra os nomes habilitados que ainda estão ativos", () => {
    const html = renderToStaticMarkup(createElement(AvisoDeFuncoesHabilitadas, { habilitadas: ["STAFF", "TREINADOR"], funcoes }));
    expect(html).toContain("Funções habilitadas:");
    expect(html).toContain("Treinador, Staff");
    expect(html).not.toContain(TEXTO_NENHUMA_FUNCAO_HABILITADA);
  });
});
