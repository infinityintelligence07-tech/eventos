import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { semearNoBanco } from "../../../../scripts/demo/aplicar-seed";
import { lerPrecheck, RecusaDaPremissa } from "../../../../scripts/demo/precheck";
import { semearDemo } from "../../../../scripts/demo/semear";
import { conectar } from "../../../../scripts/demo/sessao";

import { ATOR_DO_TESTE, marcarBanco, prepararSessaoDoSeed, urlDaSessaoDoSeed } from "./preparo";

const TEXTO = "são testes: decisão literal desta execução de teste";
const PESSOAS = 12;

// O banco começa com 2 mensagens ENVIADAS e 3 ações de USUARIO recentes, como a base que o time usou para testar.
describe.skipIf(!TEST_DATABASE_URL)("opção B: contagens exatas de mensagem enviada e de ação de usuário", () => {
  let teste: BancoDeTeste;
  let url = "";

  const um = async (texto: string, params: unknown[] = []) => ((await teste.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const linhasDoSeed = async () => ((await teste.sql("select count(*)::int as n from eventos.seed_item")) as { n: number }[])[0]!.n;
  const acaoDeUsuario = async (quando = "now()") => {
    await teste.sql(
      `insert into eventos.registro_acao (entidade, entidade_id, acao, origem, usuario_id, dados, criado_em)
       values ('CONFIGURACAO', public.uuid_v7(), 'TESTE_DO_TIME', 'USUARIO', $1, '{}', ${quando})`,
      [ATOR_DO_TESTE],
    );
  };
  const comSessao = async <T>(trabalho: (sessao: Awaited<ReturnType<typeof conectar>>) => Promise<T>): Promise<T> => {
    const sessao = await conectar({ url, alvo: "local" });
    try {
      return await trabalho(sessao);
    } finally {
      await sessao.cliente.end();
    }
  };

  beforeAll(async () => {
    teste = await criarBancoDeTeste();
    const base = new URL(TEST_DATABASE_URL!);
    const nome = String((await um("select current_database() as n")).n);
    await prepararSessaoDoSeed(teste.sql);
    await marcarBanco(teste.sql, "local");
    url = urlDaSessaoDoSeed(base.toString(), nome);
    await teste.sql(`insert into core.usuario (id, email) values ($1, 'dono-testes@exemplo.test')`, [ATOR_DO_TESTE]);
    await teste.sql(`insert into eventos.local (nome, tipo, cidade, uf) values ('Hotel Testes', 'HOTEL', 'Sao Paulo', 'SP')`);
    await teste.sql(
      `with pessoas as (
         insert into core.pessoa (nome_completo)
         select 'Pessoa de teste ' || g from generate_series(1, ${PESSOAS}) g
         returning id
       )
       insert into eventos.pessoa_evento (pessoa_id, iam_control_user_id)
       select id, row_number() over (order by id) from pessoas`,
    );
    const evento = await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, status_escala, aprovado_em)
       values ('Futuro testes', 'TST001', now() + interval '3 days', now() + interval '4 days', 'PLANEJADO', 'APROVADA', now())
       returning id`,
    );
    const escala = await um(
      `insert into eventos.escala (evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
       values ($1, (now() + interval '3 days')::date, '08:00', '18:00', 12, 'ABERTA') returning id`,
      [evento.id],
    );
    // O evento acima recebe uma convocação de verdade e fica fora do seed; este, vazio, é o que o seed preenche.
    const vazio = await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status)
       values ('Futuro vazio', 'TST002', now() + interval '5 days', now() + interval '6 days', 'PLANEJADO')
       returning id`,
    );
    await teste.sql(
      `insert into eventos.escala (evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
       values ($1, (now() + interval '5 days')::date, '08:00', '18:00', 6, 'ABERTA')`,
      [vazio.id],
    );
    const pessoa = await um("select pessoa_id as id from eventos.pessoa_evento order by pessoa_id limit 1");
    const convocacao = await um(`insert into eventos.convocacao (escala_id, pessoa_id, status) values ($1, $2, 'ACEITA') returning id`, [
      escala.id,
      pessoa.id,
    ]);
    const modelo =
      ((await teste.sql(`select id from eventos.modelo_copy order by id limit 1`)) as { id: string }[])[0] ??
      (await um(`insert into eventos.modelo_copy (tipo, nome, corpo) values ('ESCALACAO', 'Escalação', 'Oi') returning id`));
    for (let i = 0; i < 2; i += 1) {
      await teste.sql(
        `insert into eventos.mensagem (convocacao_id, modelo_id, texto, dados_hash, canal, status, enviada_em)
         values ($1, $2, 'copy', repeat('a', 64), 'COPIADO', 'ENVIADA', now())`,
        [convocacao.id, modelo.id],
      );
    }
    // Fora da contagem: mensagem só gerada, ação antiga e ação do sistema.
    await teste.sql(
      `insert into eventos.mensagem (convocacao_id, modelo_id, texto, dados_hash) values ($1, $2, 'copy', repeat('b', 64))`,
      [convocacao.id, modelo.id],
    );
    for (let i = 0; i < 3; i += 1) await acaoDeUsuario();
    await acaoDeUsuario("now() - interval '40 days'");
    await teste.sql(
      `insert into eventos.registro_acao (entidade, entidade_id, acao, origem, dados) values ('CONFIGURACAO', public.uuid_v7(), 'SINCRONIZADO', 'SISTEMA', '{}')`,
    );
  }, 120_000);

  afterAll(async () => {
    await teste?.encerrar();
  });

  it("sem as flags, mensagem enviada e ação recente continuam abortando", async () => {
    await comSessao(async (sessao) => {
      await expect(lerPrecheck(sessao.cliente, { n: PESSOAS, aprovacao: TEXTO })).rejects.toThrow(/ENVIADAS fora do manifesto: 2/);
      await expect(lerPrecheck(sessao.cliente, { n: PESSOAS, aprovacao: TEXTO, mensagensEnviadas: 2 })).rejects.toThrow(/USUARIO recente: 3/);
    });
    expect(await linhasDoSeed()).toBe(0);
  });

  it("contagem diferente da aceita aborta, maior ou menor", async () => {
    await comSessao(async (sessao) => {
      const aceite = { n: PESSOAS, aprovacao: TEXTO, mensagensEnviadas: 2, registroUsuario: 3 };
      await expect(lerPrecheck(sessao.cliente, { ...aceite, mensagensEnviadas: 1 })).rejects.toThrow(/contado=2 aceitar_mensagens_enviadas=1/);
      await expect(lerPrecheck(sessao.cliente, { ...aceite, mensagensEnviadas: 3 })).rejects.toThrow(/contado=2 aceitar_mensagens_enviadas=3/);
      await expect(lerPrecheck(sessao.cliente, { ...aceite, registroUsuario: 2 })).rejects.toThrow(/contado=3 aceitar_registro_usuario=2/);
      await expect(lerPrecheck(sessao.cliente, { ...aceite, registroUsuario: 4 })).rejects.toBeInstanceOf(RecusaDaPremissa);
    });
    expect(await linhasDoSeed()).toBe(0);
  });

  it("ação de usuário entre a leitura prévia e a transação aborta sem gravar", async () => {
    await comSessao(async (sessao) => {
      const aceite = { n: PESSOAS, aprovacao: TEXTO, mensagensEnviadas: 2, registroUsuario: 3 };
      const previa = await lerPrecheck(sessao.cliente, aceite);
      expect(previa.registroAcaoUsuarioRecente).toBe(3);
      await acaoDeUsuario();
      await expect(semearNoBanco(sessao.cliente, ATOR_DO_TESTE, previa, sessao.contexto, aceite)).rejects.toThrow(
        /registro_usuario_recente contado=4 aceitar_registro_usuario=3/,
      );
    });
    expect(await linhasDoSeed()).toBe(0);
  });

  it("contagens exatas passam, e a auditoria grava o aceito e o contado na transação", async () => {
    const aceite = { n: PESSOAS, aprovacao: TEXTO, mensagensEnviadas: 2, registroUsuario: 4 };
    await comSessao(async (sessao) => {
      const previa = await lerPrecheck(sessao.cliente, aceite);
      const resultado = await semearNoBanco(sessao.cliente, ATOR_DO_TESTE, previa, sessao.contexto, aceite);
      expect(resultado.inseridos).toBeGreaterThan(0);
      expect(resultado.auditoria).toBe(true);
    });
    const auditoria = (await teste.sql(
      `select dados->>'aceitar_pessoas_iam' as iam, dados->>'aceitar_mensagens_enviadas' as mensagens_n,
              dados->>'mensagens_enviadas_fora_do_seed' as mensagens, dados->>'aceitar_registro_usuario' as registro_n,
              dados->>'registro_usuario_recente' as registro, dados->>'aprovacao' as aprovacao
         from eventos.registro_acao where acao = 'SEED_DEMO_EXECUTADO'`,
    )) as { iam: string; mensagens_n: string; mensagens: string; registro_n: string; registro: string; aprovacao: string }[];
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({ iam: String(PESSOAS), mensagens_n: "2", mensagens: "2", registro_n: "4", registro: "4" });
    expect(auditoria[0]!.aprovacao).toContain(TEXTO);
  });

  it("o próprio seed não muda as duas contagens: a segunda execução passa e insere 0", async () => {
    const aceite = { n: PESSOAS, aprovacao: TEXTO, mensagensEnviadas: 2, registroUsuario: 4 };
    const antes = await linhasDoSeed();
    await comSessao(async (sessao) => {
      const previa = await lerPrecheck(sessao.cliente, aceite);
      expect(previa).toMatchObject({ mensagensEnviadasForaDoSeed: 2, registroAcaoUsuarioRecente: 4 });
      const resultado = await semearNoBanco(sessao.cliente, ATOR_DO_TESTE, previa, sessao.contexto, aceite);
      expect(resultado.inseridos).toBe(0);
    });
    expect(await linhasDoSeed()).toBe(antes);
  });

  it("no alvo local as flags são ignoradas", async () => {
    const antes = await linhasDoSeed();
    await expect(
      semearDemo({
        url,
        alvo: "local",
        atorUsuarioId: ATOR_DO_TESTE,
        aceitarPessoasIam: PESSOAS,
        aprovacao: TEXTO,
        aceitarMensagensEnviadas: 2,
        aceitarRegistroUsuario: 4,
      }),
    ).rejects.toBeInstanceOf(RecusaDaPremissa);
    expect(await linhasDoSeed()).toBe(antes);
  });
});
