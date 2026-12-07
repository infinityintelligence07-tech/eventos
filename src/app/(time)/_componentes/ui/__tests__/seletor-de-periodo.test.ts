import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { LimparFiltros } from "../barra-de-filtros";
import { concluirEnvio, limitesCruzados, NAVEGACAO_DO_PERIODO, tratarEnvio } from "../seletor-de-periodo-logica";
import { parametrosOcultosDoSeletor, SeletorDePeriodo } from "../seletor-de-periodo";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard/agencia",
  useSearchParams: () => new URLSearchParams("inicio=2026-02-31&fim=2026-03-01&polo=POA&ver=voos"),
  useRouter: () => ({ push: () => undefined, replace: () => undefined }),
}));

vi.mock("../atividade", () => ({
  useRoteador: () => ({ push: () => undefined, replace: () => undefined }),
}));

const HOJE = "2026-11-30";
const nomes = { inicio: "inicio", fim: "fim" };

const base = {
  inicio: "2026-11-01",
  fim: "2026-11-30",
  hoje: HOJE,
  min: "2020-01-01",
  max: "2028-12-31",
  caminho: "/dashboard/agencia",
  ajudaCriterio: "Pelo dia em que o evento começa.",
  preservar: { polo: "POA", tipo: "ASM", ver: "voos" },
};

describe("seletor de período", () => {
  it("duas instâncias na mesma página não repetem id", () => {
    const html = renderToStaticMarkup(createElement(Fragment, null, createElement(SeletorDePeriodo, base), createElement(SeletorDePeriodo, base)));
    const ids = [...html.matchAll(/id="([^"]+-inicio)"/g)].map((achado) => achado[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("mostra o período para aplicar sem GET de documento", () => {
    const html = renderToStaticMarkup(createElement(SeletorDePeriodo, base));

    expect(html).not.toContain('method="get"');
    expect(html).not.toContain('action="/dashboard/agencia"');
    expect(html).toContain('type="submit"');
    expect(html).toContain("Aplicar período");
    expect(html).toContain("Data de início");
    expect(html).toContain("Data de fim");
    expect(html).toContain("Pelo dia em que o evento começa.");
    expect(html).toContain("Datas no horário de Brasília.");
    expect(html).toContain('title="America/Sao_Paulo"');
    const inicio = html.slice(html.indexOf("Data de início"), html.indexOf("Data de fim"));
    const fim = html.slice(html.indexOf("Data de fim"));
    expect(inicio).toContain('min="2020-01-01"');
    expect(inicio).toContain('max="2026-11-30"');
    expect(fim).toContain('min="2026-11-01"');
    expect(fim).toContain('max="2028-12-31"');
    expect(html).not.toContain("aria-invalid");
    expect(NAVEGACAO_DO_PERIODO).toEqual({ scroll: false });
  });

  it("data impossível foca o alerta e não navega; só o campo errado fica inválido", () => {
    const html = renderToStaticMarkup(
      createElement(SeletorDePeriodo, {
        ...base,
        inicio: "2026-02-31",
        fim: "2026-03-01",
        erro: "Esta data não existe. Use o formato do calendário. A lista mostra os eventos que ainda vão acontecer.",
      }),
    );
    const inicio = html.slice(html.indexOf("Data de início"), html.indexOf("Data de fim"));
    const fim = html.slice(html.indexOf("Data de fim"));
    expect(inicio).toContain('aria-invalid="true"');
    expect(inicio).toContain("border-[var(--ds-red-deep)]");
    expect(fim).not.toContain('aria-invalid="true"');
    expect(html).toContain('role="alert"');
    expect(html).toContain('tabindex="-1"');
    expect(html).toContain("outline-[var(--ds-focus)]");
    expect(html).toContain("A lista mostra os eventos que ainda vão acontecer.");

    const focar = vi.fn();
    const navegar = vi.fn();
    const decisao = tratarEnvio({ inicio: "2026-02-31", fim: "2026-03-01", caminho: "/dashboard/agencia", nomes, hoje: HOJE });
    concluirEnvio(decisao, { focar, navegar });
    expect(decisao).toMatchObject({ ok: false, campo: "inicio", motivo: "Esta data não existe. Use o formato do calendário." });
    expect(focar).toHaveBeenCalledOnce();
    expect(navegar).not.toHaveBeenCalled();
  });

  it("aplicar empurra a URL do período e não leva periodo nem ref", () => {
    const focar = vi.fn();
    const navegar = vi.fn();
    const decisao = tratarEnvio({
      inicio: "2026-11-01",
      fim: "2026-11-30",
      caminho: "/dashboard/agencia",
      preservar: { polo: "POA", tipo: "ASM", ver: "voos" },
      nomes,
      hoje: HOJE,
    });
    concluirEnvio(decisao, { focar, navegar });
    expect(focar).not.toHaveBeenCalled();
    expect(navegar).toHaveBeenCalledOnce();
    const href = String(navegar.mock.calls[0]?.[0]);
    expect(href.startsWith("/dashboard/agencia?")).toBe(true);
    expect(href).toContain("inicio=2026-11-01");
    expect(href).toContain("fim=2026-11-30");
    expect(href).toContain("polo=POA");
    expect(href).not.toContain("periodo");
    expect(href).not.toContain("ref=");
  });

  it("limpar zera os campos e o erro some", () => {
    const sujo = renderToStaticMarkup(
      createElement(SeletorDePeriodo, {
        ...base,
        inicio: "2026-02-31",
        fim: "2026-03-01",
        erro: "Esta data não existe. Use o formato do calendário. A lista mostra os eventos que ainda vão acontecer.",
      }),
    );
    expect(sujo).toContain('value="2026-02-31"');
    expect(sujo).toContain('role="alert"');

    const limpar = renderToStaticMarkup(createElement(LimparFiltros, { nomes: ["polo", "tipo", "inicio", "fim"] }));
    expect(limpar).toContain("Limpar filtros");
    expect(limpar).toContain('href="/dashboard/agencia?ver=voos"');
    expect(limpar).not.toContain("inicio=");
    expect(limpar).not.toContain("fim=");

    const limpo = renderToStaticMarkup(createElement(SeletorDePeriodo, { ...base, inicio: "", fim: "", erro: null }));
    expect(limpo).not.toContain('value="2026-02-31"');
    expect(limpo).not.toContain('value="2026-03-01"');
    expect(limpo).not.toContain('role="alert"');
    expect(limpo).toContain('value=""');
  });

  it("sem a outra data, o limite cruzado volta a ser o geral", () => {
    expect(limitesCruzados({ min: "2020-01-01", max: "2028-12-31" }, "", "2026-03-01")).toEqual({
      inicio: { min: "2020-01-01", max: "2026-03-01" },
      fim: { min: "2020-01-01", max: "2028-12-31" },
    });
    expect(limitesCruzados({ min: "2020-01-01", max: "2028-12-31" }, "2026-03-10", "")).toEqual({
      inicio: { min: "2020-01-01", max: "2028-12-31" },
      fim: { min: "2026-03-10", max: "2028-12-31" },
    });
  });

  it("só preserva texto curto com nome simples", () => {
    expect(parametrosOcultosDoSeletor({ polo: " POA ", "a b": "x", vazio: "  ", lista: ["a"] }, nomes)).toEqual([{ nome: "polo", valor: "POA" }]);
  });
});
