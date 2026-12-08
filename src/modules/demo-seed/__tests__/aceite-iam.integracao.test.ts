import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { APROVACAO_DO_USUARIO } from "@/modules/demo-seed";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { RecusaDaPremissa } from "../../../../scripts/demo/precheck";
import { semearDemo } from "../../../../scripts/demo/semear";

import { ATOR_DO_TESTE, marcarBanco, prepararSessaoDoSeed, urlDaSessaoDoSeed } from "./preparo";

const TEXTO = "decisão literal desta execução de teste";

describe.skipIf(!TEST_DATABASE_URL)("opção A: override de pessoas com IAM", () => {
  let teste: BancoDeTeste;
  let url = "";

  const um = async (texto: string, params: unknown[] = []) => ((await teste.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const linhasDoSeed = async () => ((await teste.sql("select count(*)::int as n from eventos.seed_item")) as { n: number }[])[0]!.n;
  const md5DasPessoas = async () =>
    ((await teste.sql(
      `select 'pessoa '||md5(coalesce(string_agg(p::text,'|' order by id), '')) as h from core.pessoa p
       union all select 'pessoa_evento '||md5(coalesce(string_agg(pe::text,'|' order by pessoa_id), '')) from eventos.pessoa_evento pe
       order by 1`,
    )) as { h: string }[]).map((linha) => linha.h);
  const definirIam = async (n: number) => {
    await teste.sql("update eventos.pessoa_evento set iam_control_user_id = null");
    await teste.sql(
      `update eventos.pessoa_evento pe
          set iam_control_user_id = s.n
         from (select pessoa_id, row_number() over (order by pessoa_id) as n from eventos.pessoa_evento) s
        where pe.pessoa_id = s.pessoa_id and s.n <= $1`,
      [n],
    );
  };
  const opcoes = (extra: { aceitarPessoasIam?: number; aprovacao?: string } = {}) => ({
    url,
    alvo: "local" as const,
    atorUsuarioId: ATOR_DO_TESTE,
    ...extra,
  });

  beforeAll(async () => {
    teste = await criarBancoDeTeste();
    const base = new URL(TEST_DATABASE_URL!);
    const nome = String((await um("select current_database() as n")).n);
    await prepararSessaoDoSeed(teste.sql);
    await marcarBanco(teste.sql, "local");
    url = urlDaSessaoDoSeed(base.toString(), nome);
    await teste.sql(`insert into core.usuario (id, email) values ($1, 'dono-aceite@exemplo.test')`, [ATOR_DO_TESTE]);
    await teste.sql(`insert into eventos.local (nome, tipo, cidade, uf) values ('Hotel Aceite', 'HOTEL', 'Sao Paulo', 'SP')`);
    await teste.sql(
      `with pessoas as (
         insert into core.pessoa (nome_completo)
         select 'Pessoa IAM ' || g from generate_series(1, 137) g
         returning id
       )
       insert into eventos.pessoa_evento (pessoa_id) select id from pessoas`,
    );
    const evento = await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, status_escala, aprovado_em)
       values ('Futuro aceite', 'ACE001', now() + interval '3 days', now() + interval '4 days', 'PLANEJADO', 'APROVADA', now())
       returning id`,
    );
    await teste.sql(
      `insert into eventos.escala (evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
       values ($1, (now() + interval '3 days')::date, '08:00', '18:00', 12, 'ABERTA')`,
      [evento.id],
    );
  }, 120_000);

  afterAll(async () => {
    await teste?.encerrar();
  });

  it("sem flag, contagem 136 aborta e não grava", async () => {
    await definirIam(136);
    await expect(semearDemo(opcoes())).rejects.toBeInstanceOf(RecusaDaPremissa);
    expect(await linhasDoSeed()).toBe(0);
  });

  it("flag 136 com contagem 137 aborta e não grava", async () => {
    await definirIam(137);
    await expect(semearDemo(opcoes({ aceitarPessoasIam: 136, aprovacao: TEXTO }))).rejects.toBeInstanceOf(RecusaDaPremissa);
    expect(await linhasDoSeed()).toBe(0);
  });

  it("flag 136 com contagem 136 grava, audita N e não muda o md5 das pessoas", async () => {
    await definirIam(136);
    const antes = await md5DasPessoas();
    const resultado = await semearDemo(opcoes({ aceitarPessoasIam: 136, aprovacao: TEXTO }));
    expect(resultado.inseridos).toBeGreaterThan(0);
    expect(resultado.auditoria).toBe(true);
    const auditoria = (await teste.sql(
      `select dados->>'aceitar_pessoas_iam' as n, dados->>'pessoas_com_iam' as contado, dados->>'aprovacao' as aprovacao
         from eventos.registro_acao where acao = 'SEED_DEMO_EXECUTADO'`,
    )) as { n: string; contado: string; aprovacao: string }[];
    expect(auditoria[0]).toMatchObject({ n: "136", contado: "136" });
    expect(auditoria[0]!.aprovacao).toContain(TEXTO);
    expect(auditoria[0]!.aprovacao).toContain(APROVACAO_DO_USUARIO);
    expect(await md5DasPessoas()).toEqual(antes);
  });

  it("contagem 0 segue com qualquer N", async () => {
    await definirIam(0);
    const resultado = await semearDemo(opcoes({ aceitarPessoasIam: 7, aprovacao: TEXTO }));
    expect(resultado.execucao).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("flag sem --aprovacao ou com N inválido aborta", async () => {
    await definirIam(136);
    const antes = await linhasDoSeed();
    await expect(semearDemo(opcoes({ aceitarPessoasIam: 136 }))).rejects.toThrow(/aprovacao/);
    await expect(semearDemo(opcoes({ aceitarPessoasIam: -1, aprovacao: TEXTO }))).rejects.toThrow(/aceitar-pessoas-iam/);
    await expect(semearDemo(opcoes({ aceitarPessoasIam: 1.5, aprovacao: TEXTO }))).rejects.toThrow(/aceitar-pessoas-iam/);
    expect(await linhasDoSeed()).toBe(antes);
  });
});
