import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { APROVACAO_DO_USUARIO } from "@/modules/demo-seed";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { semearNoBanco } from "../../../../scripts/demo/aplicar-seed";
import { lerPrecheck, RecusaDaPremissa } from "../../../../scripts/demo/precheck";
import { semearDemo } from "../../../../scripts/demo/semear";
import { conectar } from "../../../../scripts/demo/sessao";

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
  const local = (extra: { aceitarPessoasIam?: number; aprovacao?: string } = {}) => ({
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

  it("N=136 com contagem 135 aborta dentro da transação e não grava", async () => {
    await definirIam(136);
    const sessao = await conectar({ url, alvo: "local" });
    try {
      const aceite = { n: 136, aprovacao: TEXTO };
      const previa = await lerPrecheck(sessao.cliente, aceite);
      await definirIam(135);
      await expect(semearNoBanco(sessao.cliente, ATOR_DO_TESTE, previa, sessao.contexto, aceite)).rejects.toThrow(/contado=135/);
    } finally {
      await sessao.cliente.end();
    }
    expect(await linhasDoSeed()).toBe(0);
  });

  it("inserção concorrente entre a leitura prévia e o LOCK aborta com rollback", async () => {
    await definirIam(136);
    const sessao = await conectar({ url, alvo: "local" });
    try {
      const aceite = { n: 136, aprovacao: TEXTO };
      const previa = await lerPrecheck(sessao.cliente, aceite);
      expect(previa.pessoasComIam).toBe(136);
      await teste.sql(
        `update eventos.pessoa_evento set iam_control_user_id = 990136
          where pessoa_id = (select pessoa_id from eventos.pessoa_evento where iam_control_user_id is null limit 1)`,
      );
      await expect(semearNoBanco(sessao.cliente, ATOR_DO_TESTE, previa, sessao.contexto, aceite)).rejects.toThrow(/contado=137/);
    } finally {
      await sessao.cliente.end();
    }
    expect(await linhasDoSeed()).toBe(0);
  });

  it("136/136 passa e a auditoria tem os cinco campos, sem mudar o md5 das pessoas", async () => {
    await definirIam(136);
    const antes = await md5DasPessoas();
    const sessao = await conectar({ url, alvo: "local" });
    try {
      const aceite = { n: 136, aprovacao: TEXTO };
      const precheck = await lerPrecheck(sessao.cliente, aceite);
      const resultado = await semearNoBanco(sessao.cliente, ATOR_DO_TESTE, precheck, sessao.contexto, aceite);
      expect(resultado.inseridos).toBeGreaterThan(0);
      expect(resultado.auditoria).toBe(true);
    } finally {
      await sessao.cliente.end();
    }
    const auditoria = (await teste.sql(
      `select dados->>'aceitar_pessoas_iam' as n, dados->>'pessoas_com_iam' as contado, dados->>'aprovacao' as aprovacao,
              dados->>'ator' as ator, dados->>'contado_em' as contado_em, usuario_id::text as usuario,
              ((dados->>'contado_em')::timestamptz = criado_em) as tempo_do_banco
         from eventos.registro_acao where acao = 'SEED_DEMO_EXECUTADO'`,
    )) as { n: string; contado: string; aprovacao: string; ator: string; contado_em: string; usuario: string; tempo_do_banco: boolean }[];
    expect(auditoria[0]).toMatchObject({ n: "136", contado: "136", ator: ATOR_DO_TESTE, usuario: ATOR_DO_TESTE, tempo_do_banco: true });
    expect(auditoria[0]!.contado_em).toBeTruthy();
    expect(auditoria[0]!.aprovacao).toContain(TEXTO);
    expect(auditoria[0]!.aprovacao).toContain(APROVACAO_DO_USUARIO);
    expect(await md5DasPessoas()).toEqual(antes);
  });

  it("N=136 com contagem 137 aborta e não grava mais nada", async () => {
    await definirIam(137);
    const antes = await linhasDoSeed();
    const sessao = await conectar({ url, alvo: "local" });
    try {
      await expect(lerPrecheck(sessao.cliente, { n: 136, aprovacao: TEXTO })).rejects.toThrow(/contado=137/);
      await expect(semearNoBanco(sessao.cliente, ATOR_DO_TESTE, { pessoasComIam: 136, sensivel: 0, mensagensEnviadasForaDoSeed: 0, registroAcaoUsuarioRecente: 0, pessoasTotal: 137, distribuicao: [] }, sessao.contexto, { n: 136, aprovacao: TEXTO })).rejects.toThrow(/contado=137/);
    } finally {
      await sessao.cliente.end();
    }
    expect(await linhasDoSeed()).toBe(antes);
  });

  it("sem flag e com contagem > 0 aborta", async () => {
    await definirIam(136);
    const antes = await linhasDoSeed();
    await expect(semearDemo(local())).rejects.toBeInstanceOf(RecusaDaPremissa);
    expect(await linhasDoSeed()).toBe(antes);
  });

  it("contagem 0 passa", async () => {
    await definirIam(0);
    const sessao = await conectar({ url, alvo: "local" });
    try {
      const precheck = await lerPrecheck(sessao.cliente, null);
      expect(precheck.pessoasComIam).toBe(0);
    } finally {
      await sessao.cliente.end();
    }
    await expect(semearDemo(local())).resolves.toEqual(expect.objectContaining({ inseridos: 0 }));
  });

  it("no alvo local a flag é ignorada", async () => {
    await definirIam(136);
    const antes = await linhasDoSeed();
    await expect(semearDemo(local({ aceitarPessoasIam: 136, aprovacao: TEXTO }))).rejects.toBeInstanceOf(RecusaDaPremissa);
    await expect(semearDemo(local({ aceitarPessoasIam: -1 }))).rejects.toBeInstanceOf(RecusaDaPremissa);
    expect(await linhasDoSeed()).toBe(antes);
    await definirIam(0);
    await expect(semearDemo(local({ aceitarPessoasIam: 7 }))).resolves.toEqual(expect.objectContaining({ inseridos: 0 }));
  });
});
