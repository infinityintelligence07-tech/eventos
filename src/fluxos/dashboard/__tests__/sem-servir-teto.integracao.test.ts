import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type * as Base from "@/fluxos/_base";
import { TETO_DO_BLOCO_SEM_SERVIR } from "@/modules/indicadores";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { carregarDashboardDoStaff } from "..";

const teste = vi.hoisted(() => ({ banco: null as BancoDeTeste | null }));
vi.mock("@/fluxos/_base", async (importOriginal) => {
  const real = await importOriginal<typeof Base>();
  return { ...real, bancoParaLeitura: async () => teste.banco!.db };
});

describe.skipIf(!TEST_DATABASE_URL)("teto da sentença sem servir", () => {
  const agora = new Date("2026-11-30T15:00:00Z");
  const total = TETO_DO_BLOCO_SEM_SERVIR + 2;

  beforeAll(async () => {
    teste.banco = await criarBancoDeTeste();
    const um = async (texto: string, params: unknown[] = []) => ((await teste.banco!.sql(texto, params)) as Record<string, string>[])[0]!;
    const polo = (await um(`insert into core.polo (codigo, nome) values ('AM', 'Americana') returning id`)).id!;
    for (let indice = 1; indice <= total; indice += 1) {
      const pessoa = (await um(`insert into core.pessoa (nome_completo, ativo) values ($1, true) returning id`, [`Pessoa ${String(indice).padStart(2, "0")}`])).id!;
      await teste.banco!.sql(`insert into eventos.pessoa_evento (pessoa_id, polo_id) values ($1, $2)`, [pessoa, polo]);
    }
    for (const codigo of ["AM_1", "AM_2"]) {
      await teste.banco!.sql(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, polo_id, tipo_evento_id)
         select $1, $1, '2026-06-01T15:00:00Z', '2026-06-02T15:00:00Z', 'PLANEJADO', $2, (select id from eventos.tipo_evento where sigla = 'ASM')`,
        [codigo, polo],
      );
    }
  }, 60_000);

  afterAll(async () => {
    await teste.banco?.encerrar();
  });

  it("no padrão devolve no máximo 8 linhas e o total do chip continua sendo o recorte inteiro", async () => {
    const dashboard = await carregarDashboardDoStaff({}, agora);

    expect(dashboard.semServir).toHaveLength(TETO_DO_BLOCO_SEM_SERVIR);
    expect(dashboard.totalSemServir).toBe(total);
    expect(dashboard.totalSemServir).toBeGreaterThan(dashboard.semServir.length);
    expect(Object.keys(dashboard.semServir[0]!).sort()).toEqual(["eventosSemServir", "nome", "pessoaId", "ultimoServico"]);
  });

  it("semServir=todos devolve todas as linhas e outro valor continua no teto", async () => {
    const todas = await carregarDashboardDoStaff({ semServir: "todos" }, agora);
    expect(todas.semServir).toHaveLength(total);
    expect(todas.totalSemServir).toBe(total);

    const outro = await carregarDashboardDoStaff({ semServir: "tudo" }, agora);
    expect(outro.semServir).toHaveLength(TETO_DO_BLOCO_SEM_SERVIR);
    expect(outro.totalSemServir).toBe(total);
  });
});
