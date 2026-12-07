import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AvisoDeFuncoesHabilitadas, TEXTO_NENHUMA_FUNCAO_HABILITADA, TEXTO_USE_FUNCOES_DESTE_TIPO } from "./_componentes/aviso-de-funcoes";

const funcoes = [
  { codigo: "TREINADOR", nome: "Treinador" },
  { codigo: "DJ", nome: "DJ" },
  { codigo: "STAFF", nome: "Staff" },
];

function aviso(habilitadas: string[], edita: boolean): string {
  return renderToStaticMarkup(
    createElement(AvisoDeFuncoesHabilitadas, {
      habilitadas,
      funcoes,
      edita,
      nomeDoTipo: "Confronto",
      idDoAviso: "sem-funcao-ASM",
      idDaSecao: "funcoes-habilitadas-ASM",
    }),
  );
}

describe("Configurações › funções habilitadas do tipo", () => {
  it("tipo sem função mostra só a faixa, e quem edita vê como abrir o painel", () => {
    const html = aviso([], true);
    expect(html).toContain(TEXTO_NENHUMA_FUNCAO_HABILITADA);
    expect(html).toContain(TEXTO_USE_FUNCOES_DESTE_TIPO);
    expect(html).toContain('id="sem-funcao-ASM"');
    expect(html).not.toContain("Sem regra");
    expect(html).not.toContain("funções habilitadas");
  });

  it("quem só lê não recebe o convite do botão", () => {
    const html = aviso([], false);
    expect(html).toContain(TEXTO_NENHUMA_FUNCAO_HABILITADA);
    expect(html).not.toContain(TEXTO_USE_FUNCOES_DESTE_TIPO);
  });

  it("código inativo na lista também deixa o tipo sem função habilitada", () => {
    expect(aviso(["PALCO"], false)).toContain(TEXTO_NENHUMA_FUNCAO_HABILITADA);
  });

  it("mostra a contagem e guarda os nomes recolhidos", () => {
    const html = aviso(["STAFF", "TREINADOR"], false);
    expect(html).toContain("2 funções habilitadas em Confronto");
    expect(html).toContain("Treinador");
    expect(html).toContain("Staff");
    expect(html).toContain("hidden");
    expect(html).not.toContain(TEXTO_NENHUMA_FUNCAO_HABILITADA);
  });
});
