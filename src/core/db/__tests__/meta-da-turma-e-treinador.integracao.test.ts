import { readFileSync } from "node:fs";
import path from "node:path";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";
import { lerCredenciaisLocais, urlLocal } from "@/test/credenciais-locais";

// Migration 0027 (ADR 0002 e ADR 0003): colunas da meta e a função TREINADOR.
// O banco de teste nasce com ela aplicada (up). O teste desce, grava um evento como era antes, sobe de novo
// e confere que a linha antiga não muda. Cada arquivo vai numa chamada só: o Postgres roda o lote numa
// transação implícita e desfaz tudo se um comando falha.

const MIGRATIONS = path.resolve(import.meta.dirname, "../migrations");
const ARQUIVO = "0027_meta-da-turma-e-treinador";
const NEGADO = /permission denied/;

describe.skipIf(!TEST_DATABASE_URL)("migration 0027 (meta da turma e função Treinador)", () => {
  let banco: BancoDeTeste;
  let eventoId = "";
  let pessoaId = "";
  let antes: Record<string, unknown> = {};
  let regrasAntes: unknown[] = [];
  let outrasFuncoes = 0;

  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const textoDaMigration = () => readFileSync(path.join(MIGRATIONS, `${ARQUIVO}.sql`), "utf8").replaceAll("--> statement-breakpoint", "");
  const executarComAvisos = async (sql: string) => {
    const credenciais = lerCredenciaisLocais();
    if (!credenciais) throw new Error("sem credenciais locais");
    const nome = (await um("select current_database() as nome")).nome as string;
    const cliente = new Client({ connectionString: urlLocal("postgres", credenciais.postgres, nome) });
    const avisos: string[] = [];
    const ouvir = (aviso: { message?: string }) => {
      if (aviso.message) avisos.push(aviso.message);
    };
    await cliente.connect();
    cliente.on("notice", ouvir);
    try {
      await cliente.query(sql);
    } finally {
      cliente.off("notice", ouvir);
      await cliente.end();
    }
    return avisos;
  };
  const subir = () => executarComAvisos(textoDaMigration());
  const descer = () => banco.sql(readFileSync(path.join(MIGRATIONS, `${ARQUIVO}.down.sql`), "utf8"));
  const backfillDeNovo = () => {
    const texto = textoDaMigration();
    const inicio = texto.indexOf("DO $$");
    const fim = texto.indexOf("END $$;");
    if (inicio < 0 || fim < 0) throw new Error("bloco do backfill não encontrado na 0027");
    return executarComAvisos(texto.slice(inicio, fim + "END $$;".length));
  };
  const origens = () =>
    banco.sql(
      `select codigo, expectativa_publico, publico_origem from eventos.evento where codigo like 'ASM_0027%' order by codigo`,
    );
  const colunas = async () =>
    (await banco.sql(
      `select column_name, data_type, is_nullable, column_default
         from information_schema.columns
        where table_schema = 'eventos' and table_name = 'evento'
          and column_name in ('meta_turma', 'publico_origem')
        order by column_name`,
    )) as { column_name: string; data_type: string; is_nullable: string; column_default: string | null }[];
  const treinador = async () =>
    (await banco.sql(`select codigo, nome, ativo, cargo_do_evento from eventos.funcao where codigo = 'TREINADOR'`)) as {
      codigo: string;
      nome: string;
      ativo: boolean;
      cargo_do_evento: boolean;
    }[];
  const linhaDoEvento = async () =>
    um(
      `select nome, codigo, status, expectativa_publico, pessoas_na_fila, alunos_confirmados
         from eventos.evento where id = $1`,
      [eventoId],
    );

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("sobe com TREINADOR e com as colunas nulas, nos tipos certos", async () => {
    expect(await treinador()).toEqual([{ codigo: "TREINADOR", nome: "Treinador", ativo: true, cargo_do_evento: false }]);
    expect(await colunas()).toEqual([
      { column_name: "meta_turma", data_type: "integer", is_nullable: "YES", column_default: null },
      { column_name: "publico_origem", data_type: "text", is_nullable: "YES", column_default: null },
    ]);
    expect(await banco.sql(`select conname, convalidated from pg_constraint where conname in ('evento_meta_turma_check', 'evento_publico_origem_check') order by conname`)).toEqual([
      { conname: "evento_meta_turma_check", convalidated: true },
      { conname: "evento_publico_origem_check", convalidated: true },
    ]);
    expect(
      await banco.sql(
        `select count(*)::int as n from eventos.tipo_evento t, jsonb_array_elements(t.regra_vagas -> 'funcoes') linha where linha ->> 'funcao' = 'TREINADOR'`,
      ),
    ).toEqual([{ n: 0 }]);
  });

  it("desce, preserva o evento que já existia e sobe de novo com a origem nula", async () => {
    await descer();
    expect(await treinador()).toEqual([]);
    expect(await colunas()).toEqual([]);

    eventoId = (
      await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, expectativa_publico, pessoas_na_fila, alunos_confirmados)
         values ('Turma antiga', 'ASM_0027', '2026-12-10T12:00:00Z', '2026-12-12T22:00:00Z', 'PLANEJADO', 340, 12, 300)
         returning id`,
      )
    ).id as string;
    pessoaId = (await um(`insert into core.pessoa (nome_completo) values ('Pessoa da 0027') returning id`)).id as string;
    const usuarioId = (await um(`insert into core.usuario (email) values ('editor-0027@exemplo.test') returning id`)).id as string;
    const comHistorico = async (codigo: string, publico: number, dados: unknown) => {
      const id = (
        await um(
          `insert into eventos.evento (nome, codigo, inicio, fim, status, expectativa_publico)
           values ($1, $2, '2026-12-10T12:00:00Z', '2026-12-12T22:00:00Z', 'PLANEJADO', $3) returning id`,
          [codigo, codigo, publico],
        )
      ).id as string;
      await banco.sql(
        `insert into eventos.registro_acao (entidade, entidade_id, evento_id, acao, usuario_id, dados)
         values ('EVENTO', $1, $1, 'DADOS_DO_EVENTO_ALTERADOS', $2, $3::jsonb)`,
        [id, usuarioId, JSON.stringify(dados)],
      );
      return id;
    };
    await comHistorico("ASM_0027_MANUAL", 100, {
      de: { expectativaPublico: 100, pessoasNaFila: null },
      para: { expectativaPublico: 180, pessoasNaFila: null },
    });
    await comHistorico("ASM_0027_FILA", 50, {
      de: { expectativaPublico: 50, pessoasNaFila: 10 },
      para: { expectativaPublico: 50, pessoasNaFila: 40 },
    });
    await comHistorico("ASM_0027_SNAKE", 70, {
      de: { expectativa_publico: 70, pessoasNaFila: null },
      para: { expectativa_publico: 90, pessoasNaFila: null },
    });
    antes = await linhaDoEvento();
    regrasAntes = await banco.sql(`select sigla, regra_vagas from eventos.tipo_evento order by sigla`);
    outrasFuncoes = (await um(`select count(*)::int as n from eventos.funcao`)).n as number;

    const avisos = await subir();
    expect(avisos).toContain("0027 backfill MANUAL: 1 evento(s)");

    expect(await linhaDoEvento()).toEqual(antes);
    expect(await um(`select meta_turma, publico_origem from eventos.evento where id = $1`, [eventoId])).toEqual({
      meta_turma: null,
      publico_origem: null,
    });
    const marcados = [
      { codigo: "ASM_0027", expectativa_publico: 340, publico_origem: null },
      { codigo: "ASM_0027_FILA", expectativa_publico: 50, publico_origem: null },
      { codigo: "ASM_0027_MANUAL", expectativa_publico: 100, publico_origem: "MANUAL" },
      { codigo: "ASM_0027_SNAKE", expectativa_publico: 70, publico_origem: null },
    ];
    expect(await origens()).toEqual(marcados);
    expect(await backfillDeNovo()).toContain("0027 backfill MANUAL: 0 evento(s)");
    expect(await origens()).toEqual(marcados);
    expect(await treinador()).toEqual([{ codigo: "TREINADOR", nome: "Treinador", ativo: true, cargo_do_evento: false }]);
    expect((await um(`select count(*)::int as n from eventos.funcao where codigo <> 'TREINADOR'`)).n).toBe(outrasFuncoes);
    expect(await banco.sql(`select sigla, regra_vagas from eventos.tipo_evento order by sigla`)).toEqual(regrasAntes);

    await banco.sql(`update eventos.evento set meta_turma = 0, publico_origem = 'META' where id = $1`, [eventoId]);
    expect(await um(`select meta_turma from eventos.evento where id = $1`, [eventoId])).toEqual({ meta_turma: 0 });
    await banco.sql(`update eventos.evento set meta_turma = 280, publico_origem = 'META' where id = $1`, [eventoId]);
    await expect(banco.sql(`update eventos.evento set meta_turma = -1 where id = $1`, [eventoId])).rejects.toThrow(/evento_meta_turma_check/);
    expect(await um(`select meta_turma from eventos.evento where id = $1`, [eventoId])).toEqual({ meta_turma: 280 });
    await banco.sql(`update eventos.evento set publico_origem = 'INSCRITOS' where id = $1`, [eventoId]);
    await banco.sql(`update eventos.evento set publico_origem = 'MANUAL' where id = $1`, [eventoId]);
    expect(await um(`select meta_turma, publico_origem, expectativa_publico from eventos.evento where id = $1`, [eventoId])).toEqual({
      meta_turma: 280,
      publico_origem: "MANUAL",
      expectativa_publico: 340,
    });
    await expect(banco.sql(`update eventos.evento set publico_origem = 'OUTRO' where id = $1`, [eventoId])).rejects.toThrow(/evento_publico_origem_check/);
    await expect(banco.sql(`update eventos.evento set publico_origem = 'meta' where id = $1`, [eventoId])).rejects.toThrow(/evento_publico_origem_check/);
    await banco.sql(`update eventos.evento set meta_turma = null, publico_origem = null where id = $1`, [eventoId]);
    expect(await linhaDoEvento()).toEqual(antes);

    await banco.sql(
      `insert into eventos.funcao (codigo, nome) values ('TREINADOR', 'Outro nome') on conflict (codigo) do nothing`,
    );
    expect(await treinador()).toEqual([{ codigo: "TREINADOR", nome: "Treinador", ativo: true, cargo_do_evento: false }]);
  });

  it("a tela grava a origem e não a meta; o worker grava a meta", async () => {
    await banco.comoPapel("app_eventos", `update eventos.evento set publico_origem = 'MANUAL' where id = $1`, [eventoId]);
    await banco.comoPapel("app_eventos", `update eventos.evento set expectativa_publico = 340 where id = $1`, [eventoId]);
    await expect(banco.comoPapel("app_eventos", `update eventos.evento set meta_turma = 10 where id = $1`, [eventoId])).rejects.toThrow(NEGADO);
    await banco.comoPapel("app_eventos_worker", `update eventos.evento set meta_turma = 10, publico_origem = 'META' where id = $1`, [eventoId]);
    await expect(banco.comoPapel("app_eventos_leitura", `update eventos.evento set publico_origem = 'META' where id = $1`, [eventoId])).rejects.toThrow(NEGADO);
    expect(await um(`select meta_turma, publico_origem, expectativa_publico from eventos.evento where id = $1`, [eventoId])).toEqual({
      meta_turma: null,
      publico_origem: null,
      expectativa_publico: 340,
    });
  });

  it("não desfaz com Treinador em uso; sem uso, desce e sobe de novo sem perder o evento", async () => {
    const treinadorId = (await um(`select id from eventos.funcao where codigo = 'TREINADOR'`)).id as string;
    const escalaId = (
      await um(
        `insert into eventos.escala (evento_id, funcao_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
         values ($1, $2, '2026-12-10', '08:00', '18:00', 1, 'ABERTA') returning id`,
        [eventoId, treinadorId],
      )
    ).id as string;
    await expect(descer()).rejects.toThrow(/linha de escala/);
    expect(await treinador()).toHaveLength(1);

    await banco.sql(`delete from eventos.escala where id = $1`, [escalaId]);
    await banco.sql(`insert into eventos.pessoa_funcao (pessoa_id, funcao_id, nivel) values ($1, $2, 'HABILITADO')`, [pessoaId, treinadorId]);
    await expect(descer()).rejects.toThrow(/habilitada como Treinador/);
    expect(await treinador()).toHaveLength(1);

    await banco.sql(`delete from eventos.pessoa_funcao where pessoa_id = $1 and funcao_id = $2`, [pessoaId, treinadorId]);
    await banco.sql(`update eventos.evento set meta_turma = 280, publico_origem = 'INSCRITOS' where id = $1`, [eventoId]);
    await descer();
    expect(await colunas()).toEqual([]);
    expect(await treinador()).toEqual([]);
    expect(await linhaDoEvento()).toEqual(antes);

    expect(await subir()).toContain("0027 backfill MANUAL: 1 evento(s)");
    expect(await um(`select meta_turma, publico_origem from eventos.evento where id = $1`, [eventoId])).toEqual({
      meta_turma: null,
      publico_origem: null,
    });
    expect(await origens()).toEqual([
      { codigo: "ASM_0027", expectativa_publico: 340, publico_origem: null },
      { codigo: "ASM_0027_FILA", expectativa_publico: 50, publico_origem: null },
      { codigo: "ASM_0027_MANUAL", expectativa_publico: 100, publico_origem: "MANUAL" },
      { codigo: "ASM_0027_SNAKE", expectativa_publico: 70, publico_origem: null },
    ]);
    expect(await linhaDoEvento()).toEqual(antes);
    expect(await treinador()).toEqual([{ codigo: "TREINADOR", nome: "Treinador", ativo: true, cargo_do_evento: false }]);
    expect(await banco.sql(`select sigla, regra_vagas from eventos.tipo_evento order by sigla`)).toEqual(regrasAntes);
  });

  it("na mesma transação, lock_timeout é 5s durante a 0027 e volta ao padrão antes do commit", async () => {
    await descer();
    const credenciais = lerCredenciaisLocais();
    if (!credenciais) throw new Error("sem credenciais locais");
    const nome = (await um("select current_database() as nome")).nome as string;
    const cliente = new Client({ connectionString: urlLocal("postgres", credenciais.postgres, nome) });
    const partes = readFileSync(path.join(MIGRATIONS, `${ARQUIVO}.sql`), "utf8")
      .split("--> statement-breakpoint")
      .map((parte) => parte.trim())
      .filter((parte) => parte.length > 0);
    const mostrar = async () => ((await cliente.query("SHOW lock_timeout")).rows[0] as { lock_timeout: string }).lock_timeout;
    await cliente.connect();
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
