import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

// Migrations 0028 e 0029 (ADR 0013). O banco de teste nasce com as duas aplicadas.
// 0028: vagas_treinador nula, de 1 a 500 quando preenchida.
// 0029: funcoes_habilitadas no tipo, com seed das funções ativas e TREINADOR só no ASM.

const MIGRATIONS = path.resolve(import.meta.dirname, "../migrations");
const FIXTURE = path.resolve(import.meta.dirname, "../../../test/fixtures/gh-schema.sql");
const NEGADO = /permission denied/;

describe.skipIf(!TEST_DATABASE_URL)("migrations 0028 e 0029 (vagas de treinador e funções habilitadas)", () => {
  let banco: BancoDeTeste;
  let eventoId = "";

  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const sqlDa = (arquivo: string) => readFileSync(path.join(MIGRATIONS, arquivo), "utf8").replaceAll("--> statement-breakpoint", "");
  const subir = async (arquivo: string) => {
    await banco.sql(sqlDa(arquivo));
  };
  const descer = async (arquivo: string) => {
    await banco.sql(readFileSync(path.join(MIGRATIONS, arquivo), "utf8"));
  };
  const codigosAtivos = async () =>
    (await banco.sql(`select codigo from eventos.funcao where ativo order by codigo`)).map((linha) => (linha as { codigo: string }).codigo);
  const listas = async () =>
    (await banco.sql(
      `select sigla, ativo, funcoes_habilitadas from eventos.tipo_evento order by sigla`,
    )) as { sigla: string; ativo: boolean; funcoes_habilitadas: string[] }[];

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    eventoId = (
      await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status)
         values ('Turma 0028', 'ASM_0028', '2026-12-10T12:00:00Z', '2026-12-12T22:00:00Z', 'PLANEJADO')
         returning id`,
      )
    ).id as string;
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("todo tipo ativo recebe as funções ativas, TREINADOR só no ASM, sem duplicata", async () => {
    const ativas = await codigosAtivos();
    expect(ativas).toContain("TREINADOR");
    const porTipo = await listas();
    const ativos = porTipo.filter((tipo) => tipo.ativo);
    expect(ativos.map((tipo) => tipo.sigla)).toEqual(expect.arrayContaining(["ASM", "IPR"]));
    for (const tipo of ativos) {
      const esperado = ativas.filter((codigo) => codigo !== "TREINADOR" || tipo.sigla === "ASM");
      expect(tipo.funcoes_habilitadas).toEqual(esperado);
      expect(new Set(tipo.funcoes_habilitadas).size).toBe(tipo.funcoes_habilitadas.length);
    }
    const asm = ativos.find((tipo) => tipo.sigla === "ASM");
    const ipr = ativos.find((tipo) => tipo.sigla === "IPR");
    expect(asm?.funcoes_habilitadas).toContain("TREINADOR");
    expect(ipr?.funcoes_habilitadas).not.toContain("TREINADOR");
  });

  it("CHECK recusa 0 e 501 com 23514 e aceita 1, 500 e NULL", async () => {
    const coluna = await um(
      `select data_type, is_nullable, column_default from information_schema.columns
        where table_schema = 'eventos' and table_name = 'evento' and column_name = 'vagas_treinador'`,
    );
    expect(coluna).toEqual({ data_type: "integer", is_nullable: "YES", column_default: null });
    expect(await um(`select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual({ vagas_treinador: null });
    await banco.sql(`update eventos.evento set vagas_treinador = null where id = $1`, [eventoId]);
    await banco.sql(`update eventos.evento set vagas_treinador = 1 where id = $1`, [eventoId]);
    await banco.sql(`update eventos.evento set vagas_treinador = 500 where id = $1`, [eventoId]);
    await expect(banco.sql(`update eventos.evento set vagas_treinador = 0 where id = $1`, [eventoId])).rejects.toMatchObject({ code: "23514" });
    await expect(banco.sql(`update eventos.evento set vagas_treinador = 501 where id = $1`, [eventoId])).rejects.toMatchObject({ code: "23514" });
    expect(await um(`select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual({ vagas_treinador: 500 });
    await banco.sql(`update eventos.evento set vagas_treinador = null where id = $1`, [eventoId]);
  });

  it("app_eventos atualiza as duas colunas e não uma coluna sem grant", async () => {
    expect(
      await banco.comoPapel("app_eventos", `update eventos.evento set vagas_treinador = 2 where id = $1 returning vagas_treinador`, [eventoId]),
    ).toEqual([{ vagas_treinador: 2 }]);
    expect(
      await banco.comoPapel(
        "app_eventos",
        `update eventos.tipo_evento set funcoes_habilitadas = funcoes_habilitadas where sigla = 'ASM' returning sigla`,
      ),
    ).toEqual([{ sigla: "ASM" }]);
    await expect(banco.comoPapel("app_eventos", `update eventos.evento set meta_turma = 10 where id = $1`, [eventoId])).rejects.toThrow(NEGADO);
    await expect(banco.comoPapel("app_eventos", `update eventos.tipo_evento set sigla = 'IPRX' where sigla = 'IPR'`)).rejects.toThrow(NEGADO);
    expect(await um(`select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual({ vagas_treinador: null });
  });

  it("app_eventos só grava códigos válidos em funcoes_habilitadas", async () => {
    const gravar = (valor: string) =>
      banco.comoPapel("app_eventos", `update eventos.tipo_evento set funcoes_habilitadas = ${valor} where sigla = 'IPR'`);
    const recusa = (valor: string) => expect(gravar(valor)).rejects.toMatchObject({ code: "23514" });
    await recusa(`ARRAY['XXX','XXX']`);
    await recusa(`ARRAY['<script>']`);
    await recusa(`ARRAY['']`);
    await recusa(`ARRAY[NULL,'A1']`);
    await recusa(`(select array_agg('F' || lpad(i::text, 2, '0')) from generate_series(1, 81) i)`);
    await recusa(`(select array_agg('C' || lpad(i::text, 4, '0')) from generate_series(1, 5000) i)`);
    await recusa(`ARRAY['ab']`);
    await recusa(`ARRAY['A']`);
    await recusa(`ARRAY['${"A".repeat(31)}']`);
    await recusa(`ARRAY[['AB','CD']]`);
    await recusa(`ARRAY['AB,CD']`);
    await recusa(`ARRAY['AB,CD','EF']`);
    expect(
      await banco.comoPapel(
        "app_eventos",
        `update eventos.tipo_evento set funcoes_habilitadas = ARRAY['AB','ABC'] where sigla = 'IPR' returning funcoes_habilitadas`,
      ),
    ).toEqual([{ funcoes_habilitadas: ["AB", "ABC"] }]);
    expect(
      await banco.comoPapel(
        "app_eventos",
        `update eventos.tipo_evento set funcoes_habilitadas = ARRAY['AB_X','AB'] where sigla = 'IPR' returning funcoes_habilitadas`,
      ),
    ).toEqual([{ funcoes_habilitadas: ["AB_X", "AB"] }]);
    expect(
      await banco.comoPapel(
        "app_eventos",
        `update eventos.tipo_evento set funcoes_habilitadas = '{}' where sigla = 'IPR' returning funcoes_habilitadas`,
      ),
    ).toEqual([{ funcoes_habilitadas: [] }]);
    expect(
      await banco.comoPapel(
        "app_eventos",
        `update eventos.tipo_evento set funcoes_habilitadas = ARRAY['DJ','STAFF'] where sigla = 'IPR' returning funcoes_habilitadas`,
      ),
    ).toEqual([{ funcoes_habilitadas: ["DJ", "STAFF"] }]);
  });

  it("desce e sobe de novo, e tipo inativo continua vazio", async () => {
    await descer("0029_funcoes-habilitadas.down.sql");
    await descer("0028_vagas-treinador.down.sql");
    expect(
      await banco.sql(
        `select column_name from information_schema.columns
          where table_schema = 'eventos' and column_name in ('vagas_treinador', 'funcoes_habilitadas')`,
      ),
    ).toEqual([]);
    await banco.sql(
      `insert into eventos.tipo_evento (sigla, nome, ativo) values ('INAT', 'Inativo', false)`,
    );
    await subir("0028_vagas-treinador.sql");
    await subir("0029_funcoes-habilitadas.sql");
    expect(await um(`select vagas_treinador from eventos.evento where id = $1`, [eventoId])).toEqual({ vagas_treinador: null });
    const ativas = await codigosAtivos();
    const porTipo = await listas();
    expect(porTipo.find((tipo) => tipo.sigla === "INAT")).toMatchObject({ ativo: false, funcoes_habilitadas: [] });
    expect(porTipo.find((tipo) => tipo.sigla === "ASM")?.funcoes_habilitadas).toEqual(ativas);
    expect(porTipo.find((tipo) => tipo.sigla === "IPR")?.funcoes_habilitadas).not.toContain("TREINADOR");
    await banco.sql(`update eventos.evento set vagas_treinador = 1 where id = $1`, [eventoId]);
    await expect(banco.sql(`update eventos.evento set vagas_treinador = 0 where id = $1`, [eventoId])).rejects.toMatchObject({ code: "23514" });
  });

  it("o migrator aplica 0028 e 0029 num banco que já está na 0027", async () => {
    if (!TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL não definida");
    const nome = `eventos_teste_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const admin = new Client({ connectionString: TEST_DATABASE_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${nome}`);
    await admin.end();
    const url = new URL(TEST_DATABASE_URL);
    url.pathname = `/${nome}`;
    const pool = new Pool({ connectionString: url.toString() });
    const pasta = mkdtempSync(path.join(tmpdir(), "eventos-ate-0027-"));
    try {
      await pool.query(readFileSync(FIXTURE, "utf8"));
      cpSync(MIGRATIONS, pasta, { recursive: true });
      const journalPath = path.join(pasta, "meta", "_journal.json");
      const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { idx: number; tag: string; when: number }[] };
      const when = Object.fromEntries(journal.entries.map((entrada) => [entrada.tag, entrada.when]));
      journal.entries = journal.entries.filter((entrada) => entrada.idx <= 27);
      writeFileSync(journalPath, JSON.stringify(journal));
      const db = drizzle({ client: pool });
      const opcoes = { migrationsSchema: "drizzle", migrationsTable: "__drizzle_migrations_eventos" };
      await migrate(db, { migrationsFolder: pasta, ...opcoes });
      const antes = (await pool.query(`select created_at from drizzle.__drizzle_migrations_eventos order by created_at`)).rows as {
        created_at: string;
      }[];
      expect(Number(antes.at(-1)?.created_at)).toBe(when["0027_meta-da-turma-e-treinador"]);
      expect(antes.some((linha) => Number(linha.created_at) === when["0028_vagas-treinador"])).toBe(false);

      await migrate(db, { migrationsFolder: MIGRATIONS, ...opcoes });
      const depois = (await pool.query(`select created_at from drizzle.__drizzle_migrations_eventos order by created_at`)).rows as {
        created_at: string;
      }[];
      const aplicados = depois.map((linha) => Number(linha.created_at));
      expect(aplicados).toContain(when["0028_vagas-treinador"]);
      expect(aplicados).toContain(when["0029_funcoes-habilitadas"]);
      expect(aplicados.filter((valor) => valor === when["0028_vagas-treinador"])).toHaveLength(1);
      // Depois da 0027 entraram quatro migrations: 0028, 0029, 0030 (marcas de edição) e 0031 (sincronizar_colaborador).
      expect(depois).toHaveLength(antes.length + 4);
      expect(aplicados).toContain(when["0030_marcas-de-edicao-do-cadastro"]);
      expect(aplicados).toContain(when["0031_sincronizar-colaborador-e-papel-do-worker"]);
      const asm = (
        await pool.query(`select funcoes_habilitadas from eventos.tipo_evento where sigla = 'ASM'`)
      ).rows[0] as { funcoes_habilitadas: string[] };
      const ipr = (
        await pool.query(`select funcoes_habilitadas from eventos.tipo_evento where sigla = 'IPR'`)
      ).rows[0] as { funcoes_habilitadas: string[] };
      expect(asm.funcoes_habilitadas).toContain("TREINADOR");
      expect(ipr.funcoes_habilitadas).not.toContain("TREINADOR");
      const coluna = (
        await pool.query(
          `select is_nullable, column_default from information_schema.columns
            where table_schema = 'eventos' and table_name = 'evento' and column_name = 'vagas_treinador'`,
        )
      ).rows[0];
      expect(coluna).toEqual({ is_nullable: "YES", column_default: null });
    } finally {
      await pool.end();
      rmSync(pasta, { recursive: true, force: true });
      const limpeza = new Client({ connectionString: TEST_DATABASE_URL });
      await limpeza.connect();
      await limpeza.query(`DROP DATABASE IF EXISTS ${nome} WITH (FORCE)`);
      await limpeza.end();
    }
  }, 60_000);
});
