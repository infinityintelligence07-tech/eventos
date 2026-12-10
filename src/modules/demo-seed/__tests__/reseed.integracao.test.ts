import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { semearDemo } from "../../../../scripts/demo/semear";

import { ATOR_DO_TESTE, marcarBanco, prepararSessaoDoSeed, urlDaSessaoDoSeed } from "./preparo";

describe.skipIf(!TEST_DATABASE_URL)("reseed com mais pessoas que a cota", () => {
  let teste: BancoDeTeste;
  let url = "";

  const um = async (texto: string, params: unknown[] = []) => ((await teste.sql(texto, params)) as Record<string, unknown>[])[0]!;

  beforeAll(async () => {
    teste = await criarBancoDeTeste();
    const base = new URL(TEST_DATABASE_URL!);
    const nome = String((await um("select current_database() as n")).n);
    await prepararSessaoDoSeed(teste.sql);
    await marcarBanco(teste.sql, "local");
    url = urlDaSessaoDoSeed(base.toString(), nome);
    await teste.sql(`insert into core.usuario (id, email) values ($1, 'dono-reseed@exemplo.test')`, [ATOR_DO_TESTE]);
    await teste.sql(`insert into eventos.local (nome, tipo, cidade, uf) values ('Hotel Reseed', 'HOTEL', 'Sao Paulo', 'SP')`);
    await teste.sql(
      `with pessoas as (
         insert into core.pessoa (nome_completo)
         select 'Pessoa reseed ' || g from generate_series(1, 40) g
         returning id
       )
       insert into eventos.pessoa_evento (pessoa_id) select id from pessoas`,
    );
    for (const codigo of ["RS001", "RS002"]) {
      const evento = await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, status_escala, aprovado_em)
         values ($1, $2, now() + interval '3 days', now() + interval '4 days', 'PLANEJADO', 'APROVADA', now())
         returning id`,
        [`Futuro ${codigo}`, codigo],
      );
      await teste.sql(
        `insert into eventos.escala (evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
         values ($1, (now() + interval '3 days')::date, '08:00', '18:00', 6, 'ABERTA')`,
        [evento.id],
      );
    }
  }, 120_000);

  afterAll(async () => {
    await teste?.encerrar();
  });

  it("três execuções com ANALYZE inserem uma vez e depois zero", async () => {
    const pessoas = ((await teste.sql("select count(*)::int as n from eventos.pessoa_evento")) as { n: number }[])[0]!.n;
    const vagas = ((await teste.sql("select min(quantidade_vagas)::int as n from eventos.escala")) as { n: number }[])[0]!.n;
    expect(pessoas).toBeGreaterThan(vagas);

    const opcoes = { url, alvo: "local" as const, atorUsuarioId: ATOR_DO_TESTE };
    const primeira = await semearDemo(opcoes);
    expect(primeira.inseridos).toBeGreaterThan(0);
    await teste.sql("ANALYZE");
    const segunda = await semearDemo(opcoes);
    await teste.sql("ANALYZE");
    const terceira = await semearDemo(opcoes);
    expect([primeira.inseridos, segunda.inseridos, terceira.inseridos]).toEqual([100, 0, 0]);
    expect(pessoas).toBeGreaterThan(vagas);
  });
});
