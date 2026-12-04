import { readFileSync } from "node:fs";
import path from "node:path";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

// Migration 0031 (ADR 0012 proposto, opção 2): vagas_treinador por evento, nula, sem default.
// O banco de teste nasce com ela aplicada (up). O teste desce, grava um evento como era antes, sobe de novo
// e confere que a linha antiga fica com a coluna nula. Cada arquivo vai numa chamada só: o Postgres roda o
// lote numa transação implícita e desfaz tudo se um comando falha.

const MIGRATIONS = path.resolve(import.meta.dirname, "../migrations");
const ARQUIVO = "0031_vagas-treinador";
const NEGADO = /permission denied/;

describe.skipIf(!TEST_DATABASE_URL)("migration 0031 (vagas de treinador)", () => {
  let banco: BancoDeTeste;
  let eventoId = "";
  let antes: Record<string, unknown> = {};
  let regrasAntes: unknown[] = [];

  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const textoDaMigration = () => readFileSync(path.join(MIGRATIONS, `${ARQUIVO}.sql`), "utf8").replaceAll("--> statement-breakpoint", "");
  const clienteDoTeste = async () => {
    if (!TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL não definida");
    const nome = (await um("select current_database() as nome")).nome as string;
    const url = new URL(TEST_DATABASE_URL);
    url.pathname = `/${nome}`;
    const cliente = new Client({ connectionString: url.toString() });
    await cliente.connect();
    return cliente;
  };
  const subir = () => banco.sql(textoDaMigration());
  const descer = () => banco.sql(readFileSync(path.join(MIGRATIONS, `${ARQUIVO}.down.sql`), "utf8"));
  const colunas = async () =>
    (await banco.sql(
      `select column_name, data_type, is_nullable, column_default
         from information_schema.columns
        where table_schema = 'eventos' and table_name = 'evento'
          and column_name = 'vagas_treinador'`,
    )) as { column_name: string; data_type: string; is_nullable: string; column_default: string | null }[];
  const definicao = () =>
    um(
      `select a.attnotnull, a.atthasdef
         from pg_attribute a
        where a.attrelid = 'eventos.evento'::regclass
          and a.attname = 'vagas_treinador'
          and not a.attisdropped`,
    );
  const linhaDoEvento = async () =>
    um(
      `select nome, codigo, status, expectativa_publico, pessoas_na_fila
         from eventos.evento where id = $1`,
      [eventoId],
    );

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("sobe com a coluna integer nula, sem default, e o CHECK validado", async () => {
    expect(await colunas()).toEqual([{ column_name: "vagas_treinador", data_type: "integer", is_nullable: "YES", column_default: null }]);
    expect(await definicao()).toEqual({ attnotnull: false, atthasdef: false });
    expect(await banco.sql(`select conname, convalidated, pg_get_constraintdef(oid) as definicao from pg_constraint where conname = 'evento_vagas_treinador_check'`)).toEqual([
      {
        conname: "evento_vagas_treinador_check",
        convalidated: true,
        definicao: "CHECK (((vagas_treinador IS NULL) OR (vagas_treinador >= 0)))",
      },
    ]);
  });

  it("evento que já existia fica NULL, aceita 0 e positivo, recusa -1 e sobrevive ao ciclo up/down/up", async () => {
    await descer();
    expect(await colunas()).toEqual([]);
    expect(await banco.sql(`select conname from pg_constraint where conname = 'evento_vagas_treinador_check'`)).toEqual([]);

    eventoId = (
      await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, expectativa_publico, pessoas_na_fila)
         values ('Turma antiga', 'ASM_0031', '2026-12-10T12:00:00Z', '2026-12-12T22:00:00Z', 'PLANEJADO', 340, 12)
         returning id`,
      )
    ).id as string;
    antes = await linhaDoEvento();
    regrasAntes = await banco.sql(`select sigla, regra_vagas from eventos.tipo_evento order by sigla`);
    const treinadorAntes = await banco.sql(`select codigo, nome from eventos.funcao where codigo = 'TREINADOR'`);

    await subir();
    expect(await colunas()).toEqual([{ column_name: "vagas_treinador", data_type: "integer", is_nullable: "YES", column_default: null }]);
    expect(await um(`select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual({ vagas_treinador: null });
    expect(await um(`select count(*)::int as n from eventos.evento where vagas_treinador is not null`)).toEqual({ n: 0 });
    expect(await linhaDoEvento()).toEqual(antes);
    expect(await banco.sql(`select sigla, regra_vagas from eventos.tipo_evento order by sigla`)).toEqual(regrasAntes);
    expect(await banco.sql(`select codigo, nome from eventos.funcao where codigo = 'TREINADOR'`)).toEqual(treinadorAntes);

    await banco.sql(`update eventos.evento set vagas_treinador = 0 where id = $1`, [eventoId]);
    expect(await um(`select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual({ vagas_treinador: 0 });
    await banco.sql(`update eventos.evento set vagas_treinador = 4 where id = $1`, [eventoId]);
    expect(await um(`select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual({ vagas_treinador: 4 });
    await expect(banco.sql(`update eventos.evento set vagas_treinador = -1 where id = $1`, [eventoId])).rejects.toThrow(/evento_vagas_treinador_check/);
    expect(await um(`select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual({ vagas_treinador: 4 });
    await banco.sql(`update eventos.evento set vagas_treinador = null where id = $1`, [eventoId]);
    expect(await linhaDoEvento()).toEqual(antes);

    await descer();
    expect(await colunas()).toEqual([]);
    expect(await linhaDoEvento()).toEqual(antes);

    await subir();
    expect(await um(`select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual({ vagas_treinador: null });
    expect(await definicao()).toEqual({ attnotnull: false, atthasdef: false });
    expect(await linhaDoEvento()).toEqual(antes);
    expect(await banco.sql(`select sigla, regra_vagas from eventos.tipo_evento order by sigla`)).toEqual(regrasAntes);
    expect(await banco.sql(`select codigo, nome from eventos.funcao where codigo = 'TREINADOR'`)).toEqual(treinadorAntes);
  });

  it("app_eventos atualiza a coluna; SELECT já vinha da tabela e INSERT continua negado", async () => {
    expect(
      await banco.comoPapel("app_eventos", `update eventos.evento set vagas_treinador = 3 where id = $1 returning vagas_treinador`, [eventoId]),
    ).toEqual([{ vagas_treinador: 3 }]);
    expect(await banco.comoPapel("app_eventos", `select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual([{ vagas_treinador: null }]);
    await expect(
      banco.comoPapel("app_eventos", `insert into eventos.evento (nome, inicio, fim, status, vagas_treinador) values ('x', now(), now(), 'PLANEJADO', 1)`),
    ).rejects.toThrow(NEGADO);
    await expect(banco.comoPapel("app_eventos_leitura", `update eventos.evento set vagas_treinador = 1 where id = $1`, [eventoId])).rejects.toThrow(NEGADO);
    expect(
      await banco.comoPapel("app_eventos_worker", `update eventos.evento set vagas_treinador = 4 where id = $1 returning vagas_treinador`, [eventoId]),
    ).toEqual([{ vagas_treinador: 4 }]);
    expect(await um(`select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual({ vagas_treinador: null });
  });

  it("na mesma transação, lock_timeout é 5s durante a 0031 e volta ao padrão antes do commit", async () => {
    await descer();
    const cliente = await clienteDoTeste();
    const partes = readFileSync(path.join(MIGRATIONS, `${ARQUIVO}.sql`), "utf8")
      .split("--> statement-breakpoint")
      .map((parte) => parte.trim())
      .filter((parte) => parte.length > 0);
    const mostrar = async () => ((await cliente.query("SHOW lock_timeout")).rows[0] as { lock_timeout: string }).lock_timeout;
    let commitou = false;
    try {
      await cliente.query("BEGIN");
      const padrao = await mostrar();
      let durante: string | undefined;
      for (const parte of partes) {
        if (/SET LOCAL lock_timeout = DEFAULT/i.test(parte)) durante = await mostrar();
        await cliente.query(parte);
      }
      const depois = await mostrar();
      const migrationSeguinte = await mostrar();
      expect(padrao).not.toBe("5s");
      expect(durante).toBe("5s");
      expect(depois).toBe(padrao);
      expect(migrationSeguinte).toBe(padrao);
      await cliente.query("COMMIT");
      commitou = true;
    } finally {
      if (!commitou) await cliente.query("ROLLBACK").catch(() => undefined);
      await cliente.end();
    }
  });
});
