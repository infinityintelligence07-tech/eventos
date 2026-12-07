import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

describe.skipIf(!TEST_DATABASE_URL)("grants de meta_turma e publico_origem", () => {
  let banco: BancoDeTeste;
  let eventoId: string;

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    eventoId = ((await banco.sql(
      `insert into eventos.evento (nome, inicio, fim, status, meta_turma, publico_origem) values ('Grants', now(), now() + interval '1 day', 'PLANEJADO', 12, null) returning id`,
    )) as [{ id: string }])[0].id;
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  const ler = (papel: "app_eventos" | "app_eventos_leitura" | "app_eventos_copia") =>
    banco.comoPapel(papel, `select meta_turma, publico_origem from eventos.evento where id = $1`, [eventoId]);

  it("os papéis de leitura enxergam as colunas novas", async () => {
    const esperado = [{ meta_turma: 12, publico_origem: null }];
    expect(await ler("app_eventos")).toEqual(esperado);
    expect(await ler("app_eventos_leitura")).toEqual(esperado);
    expect(await ler("app_eventos_copia")).toEqual(esperado);
  });

  it("comoPapel desfaz a transação: o UPDATE de publico_origem não permanece", async () => {
    await banco.comoPapel("app_eventos", `update eventos.evento set publico_origem = 'MANUAL' where id = $1`, [eventoId]);
    expect(await banco.sql(`select publico_origem from eventos.evento where id = $1`, [eventoId])).toEqual([{ publico_origem: null }]);
  });

  it("o UPDATE de publico_origem pelo app_eventos persiste depois do commit", async () => {
    const papel = banco.dbComoPapel("app_eventos");
    try {
      await papel.db.execute(sql`update eventos.evento set publico_origem = 'MANUAL' where id = ${eventoId}::uuid`);
    } finally {
      await papel.encerrar();
    }
    expect(await banco.sql(`select publico_origem from eventos.evento where id = $1`, [eventoId])).toEqual([{ publico_origem: "MANUAL" }]);
  });

  it("app_eventos não grava meta_turma e a leitura não grava publico_origem", async () => {
    const negado = /permission denied|cannot execute UPDATE in a read-only transaction/;
    await expect(banco.comoPapel("app_eventos", `update eventos.evento set meta_turma = 1 where id = $1`, [eventoId])).rejects.toThrow(negado);
    await expect(banco.comoPapel("app_eventos_leitura", `update eventos.evento set publico_origem = 'META' where id = $1`, [eventoId])).rejects.toThrow(negado);
  });
});
