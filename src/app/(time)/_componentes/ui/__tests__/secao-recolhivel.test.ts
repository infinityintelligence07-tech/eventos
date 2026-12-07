import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SecaoRecolhivel } from "../secao-recolhivel";
import {
  alternarAberto,
  atributosDoGatilho,
  classeDoGatilho,
  COMECA_ABERTO,
  idDoPainel,
  idDoTitulo,
  painelEstaOculto,
  teclaAtivaOBotao,
  textoDoProximoValor,
  textoDoValorAtual,
  tituloComContagem,
  valoresAnteriores,
} from "../secao-recolhivel-logica";

function html(
  props: { id?: string; titulo?: ReactNode; nivel?: "h2" | "h3"; aparencia?: "solta" | "cartao" } = {},
  filhos: ReactNode = "linha antiga",
): string {
  return renderToStaticMarkup(
    createElement(SecaoRecolhivel, {
      id: props.id ?? "historico",
      titulo: props.titulo ?? "Histórico",
      nivel: props.nivel,
      aparencia: props.aparencia,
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
    expect(classeDoGatilho("solta")).toContain("focus-visible:outline");
    expect(classeDoGatilho("cartao")).not.toContain("outline-none");
  });

  it("o gatilho tem hover, raio e altura do design system; no cartão não há px-1", () => {
    for (const aparencia of ["solta", "cartao"] as const) {
      const classe = classeDoGatilho(aparencia);
      expect(classe).toContain("hover:bg-[var(--ds-fill-4)]");
      expect(classe).toContain("rounded-[var(--ds-radius-sm)]");
      expect(classe).toContain("min-h-[var(--ds-hit-min)]");
      expect(classe).not.toContain("rounded-[8px]");
    }
    expect(classeDoGatilho("solta")).toContain("px-1");
    expect(classeDoGatilho("cartao")).not.toContain("px-1");
  });
});

describe("seção recolhível · contagem no título", () => {
  it("monta Histórico (0), Histórico (N) e Histórico da escala (N) em pt-BR", () => {
    expect(tituloComContagem("Histórico", 0)).toBe("Histórico (0)");
    expect(tituloComContagem("Histórico", 12)).toBe("Histórico (12)");
    expect(tituloComContagem("Histórico da escala", 4)).toBe("Histórico da escala (4)");
    expect(tituloComContagem("Valores anteriores", 1000)).toBe("Valores anteriores (1.000)");
  });

  it("valores anteriores são todas as vigências menos a atual e menos a próxima", () => {
    const vigencia = (vigenteDesde: string) => ({ vigenteDesde, ativo: true });
    expect(valoresAnteriores([vigencia("2026-10-22")], { atual: "2026-10-22", proxima: null })).toEqual([]);
    expect(
      valoresAnteriores([vigencia("2026-12-01"), vigencia("2026-10-22"), vigencia("2026-08-01")], { atual: "2026-12-01", proxima: null }).map(
        (item) => item.vigenteDesde,
      ),
    ).toEqual(["2026-10-22", "2026-08-01"]);
    expect(
      valoresAnteriores([vigencia("2027-03-01"), vigencia("2026-10-22")], { atual: "2026-10-22", proxima: "2027-03-01" }),
    ).toEqual([]);
    expect(tituloComContagem("Valores anteriores", 2)).toBe("Valores anteriores (2)");
  });

  it("as linhas fixas usam o texto e a data já formatados", () => {
    expect(textoDoValorAtual("R$ 80,00", "01/12/2026")).toBe("Valor atual: R$ 80,00 desde 01/12/2026");
    expect(textoDoProximoValor("R$ 90,00", "01/03/2027")).toBe("Próximo valor: R$ 90,00 a partir de 01/03/2027");
  });

  it.each([
    ["Histórico (0)"],
    ["Histórico (12)"],
  ])("fechado, o botão anuncia %s", (titulo) => {
    const marcado = html({ titulo });
    expect(marcado).toContain(titulo);
    expect(marcado).toContain('aria-expanded="false"');
    expect(marcado).toContain("hover:bg-[var(--ds-fill-4)]");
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
