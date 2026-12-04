import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { parametrosOcultosDoSeletor, SeletorDePeriodo } from "../seletor-de-periodo";

const base = {
  inicio: "2026-11-01",
  fim: "2026-11-30",
  caminho: "/dashboard/agencia",
  preservar: { polo: "POA", tipo: "ASM", ver: "voos", inicio: "nao-copiar", periodo: "ano", busca: ["um", "dois"], enorme: "x".repeat(81) },
};

describe("seletor de período", () => {
  it("devolve início e fim no GET e guarda os outros filtros, sem repetir as datas", () => {
    const html = renderToStaticMarkup(SeletorDePeriodo(base));

    expect(html).toContain('method="get"');
    expect(html).toContain('action="/dashboard/agencia"');
    expect(html.match(/name="inicio"/g)).toHaveLength(1);
    expect(html.match(/name="fim"/g)).toHaveLength(1);
    expect(html).toContain('value="2026-11-01"');
    expect(html).toContain('value="2026-11-30"');
    expect(html).toContain('type="date"');
    expect(html).toContain('max="2026-11-30"');
    expect(html).toContain('min="2026-11-01"');
    expect(html).toContain('name="polo"');
    expect(html).toContain('value="POA"');
    expect(html).toContain('name="tipo"');
    expect(html).toContain('name="ver"');
    expect(html).toContain("America/Sao_Paulo");
    expect(html).toContain("Aplicar");
    expect(html).not.toContain("nao-copiar");
    // O que a página pede para guardar volta no GET. `periodo` só some se a página não o mandar.
    expect(html).toContain('name="periodo"');
    expect(html).toContain('value="ano"');
    expect(html).not.toContain('name="busca"');
    expect(html).not.toContain('name="enorme"');
    expect(html).not.toContain('aria-invalid');
  });

  it("mostra o erro da validação e não coloca data malformada no campo", () => {
    const html = renderToStaticMarkup(
      SeletorDePeriodo({
        inicio: "2026-02-31",
        fim: "amanha",
        caminho: "/dashboard/agencia",
        erro: "Data inválida.",
      }),
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain("Data inválida.");
    expect(html).toContain('aria-invalid="true"');
    // 31/02 tem cara de data: o campo mostra, e o aviso diz que não vale. Texto solto não entra no input.
    expect(html).toContain('value="2026-02-31"');
    expect(html).not.toContain('value="amanha"');
  });

  it("só preserva texto curto com nome simples", () => {
    expect(parametrosOcultosDoSeletor({ polo: " POA ", "a b": "x", vazio: "  ", lista: ["a"] }, { inicio: "inicio", fim: "fim" })).toEqual([{ nome: "polo", valor: "POA" }]);
  });
});