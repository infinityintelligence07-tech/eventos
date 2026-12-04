import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SecaoRecolhivel } from "../secao-recolhivel";
import {
  alternarAberto,
  atributosDoGatilho,
  CLASSE_DO_GATILHO,
  COMECA_ABERTO,
  idDoPainel,
  idDoTitulo,
  painelEstaOculto,
  teclaAtivaOBotao,
} from "../secao-recolhivel-logica";

function html(props: { id?: string; titulo?: ReactNode; nivel?: "h2" | "h3" } = {}, filhos: ReactNode = "linha antiga"): string {
  return renderToStaticMarkup(
    createElement(SecaoRecolhivel, {
      id: props.id ?? "historico",
      titulo: props.titulo ?? "Histórico",
      nivel: props.nivel,
      children: filhos,
    }),
  );
}

describe("seção recolhível · estado", () => {
  it("começa recolhida e o clique alterna", () => {
    expect(COMECA_ABERTO).toBe(false);
    expect(alternarAberto(false)).toBe(true);
    expect(alternarAberto(true)).toBe(false);
  });

  it("o painel sai da árvore de acessibilidade enquanto está recolhido", () => {
    expect(painelEstaOculto(false)).toBe(true);
    expect(painelEstaOculto(true)).toBe(false);
  });
});

describe("seção recolhível · teclado", () => {
  // O controle é um <button>: o navegador dispara o clique no Enter e no Espaço (o Espaço não rola a página).
  // Tratar a tecla de novo no componente alternaria duas vezes. Este contrato trava as teclas; a marcação trava o button.
  it.each(["Enter", " ", "Spacebar"])("%j ativa o botão", (tecla) => {
    expect(teclaAtivaOBotao(tecla)).toBe(true);
  });

  it("outras teclas não ativam", () => {
    for (const tecla of ["Escape", "Tab", "ArrowDown", "ArrowUp", "a"]) {
      expect(teclaAtivaOBotao(tecla)).toBe(false);
    }
  });
});

describe("seção recolhível · atributos", () => {
  it("liga o botão ao painel pelo mesmo id, recolhido ou aberto", () => {
    expect(idDoTitulo("historico")).toBe("historico-titulo");
    expect(idDoPainel("historico")).toBe("historico-painel");
    expect(atributosDoGatilho("historico", false)).toEqual({
      type: "button",
      "aria-expanded": false,
      "aria-controls": "historico-painel",
    });
    expect(atributosDoGatilho("historico-regra", true)).toEqual({
      type: "button",
      "aria-expanded": true,
      "aria-controls": "historico-regra-painel",
    });
  });

  it("o foco do teclado fica visível: o gatilho não apaga o contorno", () => {
    expect(CLASSE_DO_GATILHO).toContain("focus-visible:outline");
    expect(CLASSE_DO_GATILHO).not.toContain("outline-none");
  });
});

describe("seção recolhível · marcação inicial", () => {
  it("abre recolhida: botão com aria-expanded, aria-controls e painel oculto", () => {
    const marcado = html();
    expect(marcado).toContain("<button");
    expect(marcado).toContain('type="button"');
    expect(marcado).toContain('aria-expanded="false"');
    expect(marcado).toContain('aria-controls="historico-painel"');
    expect(marcado).toContain('id="historico-painel"');
    expect(marcado).toContain('id="historico-titulo"');
    expect(marcado).toContain('aria-labelledby="historico-titulo"');
    expect(marcado).toContain("hidden");
    expect(marcado).toContain("<h3");
    expect(marcado).toContain("Histórico");
    expect(marcado).toContain("linha antiga");
    expect(marcado).toContain("focus-visible:outline");
    expect(marcado).not.toContain("outline-none");
  });

  it("o título fica dentro do heading pedido, e é o nome do botão", () => {
    const marcado = html({ id: "historico-da-escala", titulo: "Histórico da escala", nivel: "h2" });
    expect(marcado).toContain("<h2");
    expect(marcado).not.toContain("<h3");
    expect(marcado).toContain("Histórico da escala");
    expect(marcado).toContain('aria-controls="historico-da-escala-painel"');
    expect(marcado).toContain('aria-expanded="false"');
  });
});
