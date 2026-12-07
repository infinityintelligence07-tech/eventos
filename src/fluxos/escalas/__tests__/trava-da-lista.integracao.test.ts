import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { MENSAGEM_LISTA_RECUSADA, mensagemDaListaRecusada } from "@/modules/escala";
import { ESPACO_DA_TRAVA_DA_LISTA } from "@/modules/escala/repository/trava-do-tipo";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import * as escalas from "..";

const estado = vi.hoisted(() => ({ banco: null as BancoDeTeste | null }));

vi.mock("@/fluxos/_base", async (original) => {
  const base = await original<typeof import("@/fluxos/_base")>();
  return {
    ...base,
    transacao: async (_ator: unknown, trabalho: (tx: never) => Promise<unknown>) => (await import("@/fluxos/_base/banco")).transacaoNoBanco(estado.banco!.db, trabalho as never),
    bancoParaLeitura: async () => estado.banco!.db,
  };
});

describe.skipIf(!TEST_DATABASE_URL)("trava da lista do tipo na adição e no recálculo", () => {
  let banco: BancoDeTeste;
  let usuarioId: string;
  let tipoId: string;
  let eventoId: string;
  let funcaoId: string;
  const agora = new Date("2026-12-01T15:00:00Z");
  const quem = () => ({ ator: { usuarioId, pessoaId: null, origem: "LOCAL" as const }, agora });

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    estado.banco = banco;
    usuarioId = ((await banco.sql(`insert into core.usuario (email) values ('trava-lista@exemplo.test') returning id`)) as { id: string }[])[0]!.id;
    tipoId = ((await banco.sql(`select id from eventos.tipo_evento where sigla = 'ASM'`)) as { id: string }[])[0]!.id;
    eventoId = ((await banco.sql(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, status_escala, tipo_evento_id, expectativa_publico)
       values ('ASM trava', 'ASM_TRAVA', '2026-12-10T12:00:00Z', '2026-12-12T22:00:00Z', 'PLANEJADO', 'RASCUNHO', $1, 100) returning id`,
      [tipoId],
    )) as { id: string }[])[0]!.id;
    funcaoId = ((await banco.sql(`select id from eventos.funcao where codigo = 'DJ'`)) as { id: string }[])[0]!.id;
  }, 60_000);

  afterAll(async () => {
    estado.banco = null;
    await banco?.encerrar();
  });

  async function enquantoOTipoEstaTravado(trabalho: () => Promise<unknown>): Promise<void> {
    const nome = ((await banco.sql(`select current_database() as nome`)) as { nome: string }[])[0]!.nome;
    const url = new URL(TEST_DATABASE_URL!);
    url.pathname = `/${nome}`;
    const outro = new Client({ connectionString: url.toString() });
    await outro.connect();
    let terminou = false;
    try {
      await outro.query("BEGIN");
      await outro.query("SELECT pg_advisory_xact_lock($1, hashtext($2::text))", [ESPACO_DA_TRAVA_DA_LISTA, tipoId]);
      const promessa = trabalho().then(
        () => {
          terminou = true;
        },
        () => {
          terminou = true;
        },
      );
      await new Promise((resolver) => setTimeout(resolver, 400));
      expect(terminou).toBe(false);
      await outro.query("ROLLBACK");
      await promessa;
    } finally {
      await outro.query("ROLLBACK").catch(() => undefined);
      await outro.end();
    }
  }

  it("adicionar vaga espera a gravação da lista do tipo", async () => {
    await enquantoOTipoEstaTravado(() => escalas.adicionarVagaManual({ eventoId, funcaoId, quantidade: 1 }, quem()));
  });

  it("recalcular vagas espera a gravação da lista do tipo", async () => {
    await enquantoOTipoEstaTravado(() => escalas.recalcularVagasDoTipo({ tipoEventoId: tipoId }, quem()));
  });

  it("grava só códigos válidos e sem repetição", async () => {
    const antes = ((await banco.sql(`select funcoes_habilitadas from eventos.tipo_evento where id = $1`, [tipoId])) as { funcoes_habilitadas: string[] }[])[0]!.funcoes_habilitadas;
    await escalas.salvarFuncoesHabilitadas({ tipoEventoId: tipoId, codigos: ["dj", "DJ", "dj", "!!!", ""] }, quem());
    const gravada = ((await banco.sql(`select funcoes_habilitadas from eventos.tipo_evento where id = $1`, [tipoId])) as { funcoes_habilitadas: string[] }[])[0]!.funcoes_habilitadas;
    expect(gravada).toEqual(["DJ"]);
    await banco.sql(`update eventos.tipo_evento set funcoes_habilitadas = $2::text[] where id = $1`, [tipoId, antes]);
  });

  it("o CHECK da lista vira mensagem sem SQL", async () => {
    const consulta = banco.sql(`update eventos.tipo_evento set funcoes_habilitadas = '{DJ,DJ}' where id = $1`, [tipoId]);
    await expect(consulta).rejects.toMatchObject({ code: "23514" });
    let erro: unknown;
    try {
      await banco.sql(`update eventos.tipo_evento set funcoes_habilitadas = '{DJ,DJ}' where id = $1`, [tipoId]);
    } catch (capturado) {
      erro = capturado;
    }
    const mensagem = mensagemDaListaRecusada(erro);
    expect(mensagem).toBe(MENSAGEM_LISTA_RECUSADA);
    expect(mensagem).not.toContain("{DJ,DJ}");
    expect(mensagem).not.toContain("tipo_evento");
  });
});
