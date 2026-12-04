import { describe, expect, it } from "vitest";

import { lerPeriodo } from "../periodo";
import { FUSO_DO_INTERVALO, intervaloExplicitoSchema, lerIntervalo } from "../intervalo";

const HOJE = "2026-11-30";

describe("validação Zod do intervalo", () => {
  it("aceita duas datas reais com início igual ou anterior ao fim", () => {
    expect(intervaloExplicitoSchema.safeParse({ inicio: "2026-11-01", fim: "2026-11-30" }).success).toBe(true);
    expect(intervaloExplicitoSchema.safeParse({ inicio: "2024-02-29", fim: "2024-02-29" }).success).toBe(true);
  });

  it("recusa data inexistente, formato estranho e início depois do fim", () => {
    expect(intervaloExplicitoSchema.safeParse({ inicio: "2026-02-29", fim: "2026-03-01" }).success).toBe(false);
    expect(intervaloExplicitoSchema.safeParse({ inicio: "2026-11-31", fim: "2026-12-01" }).success).toBe(false);
    expect(intervaloExplicitoSchema.safeParse({ inicio: "01/11/2026", fim: "2026-11-30" }).success).toBe(false);
    expect(intervaloExplicitoSchema.safeParse({ inicio: "2026-11-30", fim: "2026-11-01" }).success).toBe(false);
  });
});

describe("leitura do período na URL", () => {
  it("sem datas não inventa intervalo: a tela é que escolhe o padrão", () => {
    expect(lerIntervalo({}, HOJE)).toEqual({ ok: true, origem: "ausente" });
    expect(lerIntervalo({ inicio: "  ", fim: "" }, HOJE)).toEqual({ ok: true, origem: "ausente" });
    // O `periodo` do staff não é mês/ano. Não pode virar o mês de hoje.
    expect(lerIntervalo({ periodo: "12-meses" }, HOJE, { mesAno: true })).toEqual({ ok: true, origem: "ausente" });
  });

  it("sem `mesAno`, `periodo` e `ref` não filtram: é o contrato da dashboard da agência", () => {
    expect(lerIntervalo({ periodo: "mes", ref: "2026-11" }, HOJE)).toEqual({ ok: true, origem: "ausente" });
    expect(lerIntervalo({ periodo: "ano", ref: "2025" }, HOJE, { mesAno: false })).toEqual({ ok: true, origem: "ausente" });
    expect(lerIntervalo({ ref: "2026-12" }, HOJE, { mesAno: false })).toEqual({ ok: true, origem: "ausente" });
    // Datas explícitas continuam valendo com o fallback desligado.
    expect(lerIntervalo({ inicio: "2026-03-01", fim: "2026-03-10", periodo: "ano", ref: "2025" }, HOJE, { mesAno: false })).toMatchObject({
      ok: true,
      origem: "intervalo",
      intervalo: { inicio: "2026-03-01", fim: "2026-03-10" },
    });
  });

  it("datas explícitas valem, com fuso de São Paulo e `ate` no dia seguinte ao fim", () => {
    expect(lerIntervalo({ inicio: " 2026-11-01 ", fim: "2026-11-30" }, HOJE)).toEqual({
      ok: true,
      origem: "intervalo",
      intervalo: {
        inicio: "2026-11-01",
        fim: "2026-11-30",
        de: "2026-11-01",
        ate: "2026-12-01",
        fuso: FUSO_DO_INTERVALO,
        rotulo: "01/11/2026 a 30/11/2026",
      },
    });
    expect(lerIntervalo({ inicio: "2026-11-30", fim: "2026-11-30" }, HOJE)).toMatchObject({
      ok: true,
      intervalo: { inicio: "2026-11-30", fim: "2026-11-30", de: "2026-11-30", ate: "2026-12-01", rotulo: "30/11/2026" },
    });
  });

  it("as datas explícitas vencem o mês/ano, mesmo quando são inválidas", () => {
    expect(lerIntervalo({ inicio: "2026-03-01", fim: "2026-03-10", periodo: "ano", ref: "2025" }, HOJE)).toMatchObject({
      ok: true,
      origem: "intervalo",
      intervalo: { inicio: "2026-03-01", fim: "2026-03-10" },
    });
    expect(lerIntervalo({ inicio: "2026-03-10", fim: "2026-03-01", periodo: "mes", ref: "2026-11" }, HOJE)).toEqual({
      ok: false,
      motivo: "A data de início precisa ser igual ou anterior à data de fim.",
      campo: "fim",
    });
    expect(lerIntervalo({ inicio: "2026-11-01", periodo: "mes", ref: "2026-11" }, HOJE)).toEqual({
      ok: false,
      motivo: "Informe a data de início e a data de fim.",
      campo: "fim",
    });
    expect(lerIntervalo({ inicio: "2026-02-31", fim: "2026-03-01" }, HOJE)).toEqual({
      ok: false,
      motivo: "Esta data não existe. Use o formato do calendário.",
      campo: "inicio",
    });
    // Lista na URL não vira data, nem cai no mês/ano que veio junto.
    expect(lerIntervalo({ inicio: ["2026-11-01"], fim: "2026-11-30", ref: "2026-01" }, HOJE)).toEqual({ ok: false, motivo: "Data inválida.", campo: "inicio" });
  });

  it("sem datas, mês/ano usa o mesmo intervalo de `lerPeriodo` (a aba Geral não muda)", () => {
    const pedido = { periodo: "mes" as const, ref: "2026-11", inicio: "2020-01-01", fim: "2020-01-02" };
    // `lerPeriodo` ignora início/fim: o filtro de mês/ano continua igual.
    expect(lerPeriodo(pedido, HOJE)).toMatchObject({ referencia: "2026-11", de: "2026-11-01", ate: "2026-12-01" });

    const mes = lerPeriodo({ ref: "2026-12" }, HOJE);
    expect(lerIntervalo({ ref: "2026-12" }, HOJE, { mesAno: true })).toEqual({
      ok: true,
      origem: "mes-ano",
      intervalo: {
        inicio: mes.de,
        fim: "2026-12-31",
        de: mes.de,
        ate: mes.ate,
        fuso: "America/Sao_Paulo",
        rotulo: "01/12/2026 a 31/12/2026",
      },
    });
    const ano = lerPeriodo({ periodo: "ano", ref: "2025" }, HOJE);
    expect(lerIntervalo({ periodo: "ano", ref: "2025" }, HOJE, { mesAno: true })).toMatchObject({
      ok: true,
      origem: "mes-ano",
      intervalo: { de: ano.de, ate: ano.ate, inicio: "2025-01-01", fim: "2025-12-31" },
    });
  });

  it("recusa ano fora do alcance do mês/ano (2020 até dois anos à frente de hoje)", () => {
    expect(lerIntervalo({ inicio: "2019-12-31", fim: "2020-01-02" }, HOJE)).toEqual({ ok: false, motivo: "Use datas entre 2020 e 2028.", campo: "inicio" });
    expect(lerIntervalo({ inicio: "2028-12-01", fim: "2028-12-31" }, HOJE).ok).toBe(true);
    expect(lerIntervalo({ inicio: "2029-01-01", fim: "2029-01-02" }, HOJE)).toEqual({ ok: false, motivo: "Use datas entre 2020 e 2028.", campo: "ambos" });
  });

  it("hoje inválido é erro de quem chama, não um período aberto", () => {
    expect(() => lerIntervalo({}, "hoje")).toThrow(/AAAA-MM-DD/);
  });
});
