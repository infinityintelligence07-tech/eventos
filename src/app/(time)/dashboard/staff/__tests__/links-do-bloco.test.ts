import { describe, expect, it } from "vitest";

import { linksDoBlocoSemServir, ROTULO_VER_MENOS_SEM_SERVIR } from "../links-do-bloco";

describe("links do bloco sem servir", () => {
  const parametros = { periodo: "este-ano", polo: "POA", funcao: "DJ", busca: "ana" };

  it("os três links não rolam a página e mantêm a âncora #sem-servir", () => {
    const links = linksDoBlocoSemServir(parametros);

    expect(links.verTodas.scroll).toBe(false);
    expect(links.verMenos.scroll).toBe(false);
    expect(links.limparPoloEFuncao.scroll).toBe(false);
    expect(links.verTodas.href).toContain("#sem-servir");
    expect(links.verMenos.href).toContain("#sem-servir");
    expect(links.limparPoloEFuncao.href).toContain("#sem-servir");
  });

  it("Ver todas liga semServir=todos e conserva os outros parâmetros; Ver menos tira só esse", () => {
    const links = linksDoBlocoSemServir(parametros);

    expect(links.verTodas.href).toContain("semServir=todos");
    expect(links.verTodas.href).toContain("periodo=este-ano");
    expect(links.verTodas.href).toContain("polo=POA");
    expect(links.verTodas.href).toContain("funcao=DJ");
    expect(links.verMenos.href).not.toContain("semServir");
    expect(links.verMenos.href).toContain("polo=POA");
    expect(links.verMenos["aria-label"]).toBe(ROTULO_VER_MENOS_SEM_SERVIR);
    expect(links.verTodas["aria-label"]).toBeUndefined();
  });

  it("Limpar polo e função tira os dois filtros e conserva o período", () => {
    const links = linksDoBlocoSemServir(parametros);

    expect(links.limparPoloEFuncao.href).not.toContain("polo=");
    expect(links.limparPoloEFuncao.href).not.toContain("funcao=");
    expect(links.limparPoloEFuncao.href).toContain("periodo=este-ano");
    expect(links.limparPoloEFuncao.href).toContain("busca=ana");
  });
});
