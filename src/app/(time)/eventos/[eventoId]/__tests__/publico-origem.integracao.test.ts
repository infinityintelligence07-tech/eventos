import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Ator } from "@/core/autorizacao";
import { MENSAGEM_ACESSO_NEGADO } from "@/core/autorizacao";
import type { Db } from "@/core/db/database";
import { MENSAGEM_ORIGEM_PROIBIDA } from "@/modules/eventos";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

const ambiente = vi.hoisted(() => ({ db: null as Db | null, porta: 0, ator: null as Ator | null }));

vi.mock("@/core/db/client", () => ({
  get db() {
    return ambiente.db;
  },
}));
vi.mock("@/core/ambiente", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  situacaoDoAmbiente: () => ({ liberada: true, modo: "LOCAL" }),
  portaDoBancoConfigurado: () => ambiente.porta,
  modoLocal: () => true,
}));
vi.mock("@/app/(time)/_servidor/usuario-atual", () => ({ obterAtor: async () => ambiente.ator }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { salvarDadosDoEvento } = await import("../acoes");
const { MENSAGEM_SEM_SESSAO } = await import("@/app/(time)/_servidor/acao");

describe.skipIf(!TEST_DATABASE_URL)("a tela grava a origem do público só como MANUAL", () => {
  let banco: BancoDeTeste;
  let eventoId: string;
  let usuarioId: string;

  const atorCom = (...perfis: Ator["perfis"]): Ator => ({ usuarioId, pessoaId: null, nome: "Teste", email: "t@exemplo.test", perfis, origem: "LOCAL" });
  const formulario = (campos: Record<string, string>) => {
    const form = new FormData();
    for (const [chave, valor] of Object.entries(campos)) form.set(chave, valor);
    return form;
  };
  const versao = async () =>
    ((await banco.sql(`select to_char(atualizado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as versao from eventos.evento where id = $1`, [eventoId])) as { versao: string }[])[0]!.versao;
  const estado = async () =>
    ((await banco.sql(`select expectativa_publico, publico_origem from eventos.evento where id = $1`, [eventoId])) as { expectativa_publico: number | null; publico_origem: string | null }[])[0]!;
  const registros = async () =>
    (await banco.sql(`select origem, usuario_id, dados from eventos.registro_acao where entidade = 'EVENTO' and entidade_id = $1 and acao = 'DADOS_DO_EVENTO_ALTERADOS' order by criado_em`, [eventoId])) as {
      origem: string;
      usuario_id: string;
      dados: { de: Record<string, unknown>; para: Record<string, unknown> };
    }[];

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    const [{ nome }] = (await banco.sql("select current_database() as nome")) as [{ nome: string }];
    await banco.sql(`alter database ${nome} set eventos.ambiente = 'local'`);
    ambiente.db = banco.db;
    ambiente.porta = Number(new URL(TEST_DATABASE_URL!).port || 5432);
    usuarioId = ((await banco.sql(`insert into core.usuario (email) values ('time@exemplo.test') returning id`)) as [{ id: string }])[0].id;
    const tipoId = ((await banco.sql(`select id from eventos.tipo_evento where sigla = 'ASM'`)) as [{ id: string }])[0].id;
    eventoId = ((await banco.sql(
      `insert into eventos.evento (nome, inicio, fim, status, tipo_evento_id, expectativa_publico) values ('ASM teste', '2026-12-12T12:00:00Z', '2026-12-14T22:00:00Z', 'PLANEJADO', $1, 20) returning id`,
      [tipoId],
    )) as [{ id: string }])[0].id;
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it.each(["META", "INSCRITOS", "MANUAL"] as const)("valor %s no formulário não é gravado", async (publicoOrigem) => {
    ambiente.ator = atorCom("EVENTOS_LIDER");
    const antes = await estado();
    const resultado = await salvarDadosDoEvento({ ok: true }, formulario({ eventoId, expectativaPublico: "99", atualizadoEm: await versao(), publicoOrigem }));
    expect(resultado).toMatchObject({ ok: false, campos: { publicoOrigem: [MENSAGEM_ORIGEM_PROIBIDA] } });
    expect(await estado()).toEqual(antes);
    expect(await registros()).toEqual([]);
  });

  it("sem perfil: a permissão recusa antes de gravar, mesmo com META no formulário", async () => {
    ambiente.ator = atorCom();
    const antes = await estado();
    await expect(salvarDadosDoEvento({ ok: true }, formulario({ eventoId, expectativaPublico: "99", atualizadoEm: await versao(), publicoOrigem: "META" }))).resolves.toEqual({
      ok: false,
      erro: MENSAGEM_ACESSO_NEGADO,
    });
    expect(await estado()).toEqual(antes);
  });

  it("sem sessão: recusa antes de gravar", async () => {
    ambiente.ator = null;
    const antes = await estado();
    await expect(salvarDadosDoEvento({ ok: true }, formulario({ eventoId, expectativaPublico: "99", atualizadoEm: await versao() }))).resolves.toEqual({
      ok: false,
      erro: MENSAGEM_SEM_SESSAO,
    });
    expect(await estado()).toEqual(antes);
  });

  it("salvar só a fila mantém a origem e a auditoria não registra troca de origem", async () => {
    ambiente.ator = atorCom("EVENTOS_LIDER");
    const tipoId = ((await banco.sql(`select id from eventos.tipo_evento where sigla = 'CONF'`)) as [{ id: string }])[0].id;
    const filaId = ((await banco.sql(
      `insert into eventos.evento (nome, inicio, fim, status, tipo_evento_id, expectativa_publico, publico_origem, pessoas_na_fila)
       values ('CONF fila', '2026-12-12T12:00:00Z', '2026-12-14T22:00:00Z', 'PLANEJADO', $1, 20, 'META', 1) returning id`,
      [tipoId],
    )) as [{ id: string }])[0].id;
    const versaoDaFila = ((await banco.sql(
      `select to_char(atualizado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as versao from eventos.evento where id = $1`,
      [filaId],
    )) as { versao: string }[])[0]!.versao;

    const resultado = await salvarDadosDoEvento(
      { ok: true },
      formulario({ eventoId: filaId, expectativaPublico: "20", pessoasNaFila: "8", atualizadoEm: versaoDaFila }),
    );
    expect(resultado.ok).toBe(true);
    const gravado = ((await banco.sql(
      `select expectativa_publico, pessoas_na_fila, publico_origem from eventos.evento where id = $1`,
      [filaId],
    )) as { expectativa_publico: number; pessoas_na_fila: number; publico_origem: string }[])[0]!;
    expect(gravado).toEqual({ expectativa_publico: 20, pessoas_na_fila: 8, publico_origem: "META" });
    const historico = (await banco.sql(
      `select dados from eventos.registro_acao where entidade = 'EVENTO' and entidade_id = $1 and acao = 'DADOS_DO_EVENTO_ALTERADOS'`,
      [filaId],
    )) as { dados: { de: Record<string, unknown>; para: Record<string, unknown> } }[];
    expect(historico.at(-1)?.dados.de.publicoOrigem).toBe("META");
    expect(historico.at(-1)?.dados.para.publicoOrigem).toBe("META");
    expect(historico.at(-1)?.dados.para.pessoasNaFila).toBe(8);
  });

  it.each(["EVENTOS_TIME", "EVENTOS_LIDER"] as const)("%s grava MANUAL e a origem no registro, sem usar o valor do formulário", async (perfil) => {
    ambiente.ator = atorCom(perfil);
    const antes = await estado();
    const resultado = await salvarDadosDoEvento({ ok: true }, formulario({ eventoId, expectativaPublico: perfil === "EVENTOS_TIME" ? "40" : "41", atualizadoEm: await versao() }));
    expect(resultado.ok).toBe(true);
    const gravado = await estado();
    expect(gravado.publico_origem).toBe("MANUAL");
    expect(gravado.expectativa_publico).toBe(perfil === "EVENTOS_TIME" ? 40 : 41);
    const historico = await registros();
    expect(historico.at(-1)).toMatchObject({
      origem: "USUARIO",
      usuario_id: usuarioId,
      dados: {
        de: { publicoOrigem: antes.publico_origem, expectativaPublico: antes.expectativa_publico },
        para: { publicoOrigem: "MANUAL", expectativaPublico: gravado.expectativa_publico },
      },
    });
  });
});
