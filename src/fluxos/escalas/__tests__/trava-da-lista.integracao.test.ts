import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { salvarDadosDoEvento } from "@/fluxos/eventos";
import { criarRepositorioVagas, gerarVagasDoEvento, MENSAGEM_LISTA_RECUSADA, mensagemDaListaRecusada } from "@/modules/escala";
import { ESPACO_DA_TRAVA_DA_LISTA } from "@/modules/escala/repository/trava-do-tipo";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import * as escalas from "..";

function codigoDeDeadlock(erro: unknown): boolean {
  if (!erro || typeof erro !== "object") return false;
  if ("code" in erro && erro.code === "40P01") return true;
  if ("cause" in erro) return codigoDeDeadlock(erro.cause);
  return false;
}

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

  async function novoEvento(codigo: string): Promise<string> {
    const linhas = (await banco.sql(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, status_escala, tipo_evento_id, expectativa_publico)
       values ($2, $3, '2026-12-20T12:00:00Z', '2026-12-21T22:00:00Z', 'PLANEJADO', 'RASCUNHO', $1, 100) returning id`,
      [tipoId, `ASM ${codigo}`, codigo],
    )) as { id: string }[];
    return linhas[0]!.id;
  }

  /** Segura a linha do evento. Os dois lados esperam (um no advisory, o outro na linha) e terminam sem 40P01. */
  async function osDoisTerminam(evento: string, um: () => Promise<unknown>, outro: () => Promise<unknown>): Promise<void> {
    const nome = ((await banco.sql(`select current_database() as nome`)) as { nome: string }[])[0]!.nome;
    const url = new URL(TEST_DATABASE_URL!);
    url.pathname = `/${nome}`;
    const cliente = new Client({ connectionString: url.toString() });
    await cliente.connect();
    let terminaram = 0;
    const contar = (trabalho: () => Promise<unknown>) =>
      trabalho().then(
        () => {
          terminaram += 1;
        },
        (erro: unknown) => {
          terminaram += 1;
          if (codigoDeDeadlock(erro)) throw new Error("deadlock 40P01");
          throw erro;
        },
      );
    try {
      await cliente.query("BEGIN");
      await cliente.query("SELECT id FROM eventos.evento WHERE id = $1 FOR UPDATE", [evento]);
      const lados = Promise.all([contar(um), contar(outro)]);
      await new Promise((resolver) => setTimeout(resolver, 500));
      expect(terminaram).toBe(0);
      await cliente.query("ROLLBACK");
      await lados;
    } finally {
      await cliente.query("ROLLBACK").catch(() => undefined);
      await cliente.end();
    }
  }

  it("recalcular e adicionar vaga terminam, um espera, sem deadlock", async () => {
    const evento = await novoEvento("ASM_ADD_TRAVA");
    const treinador = ((await banco.sql(`select id from eventos.funcao where codigo = 'TREINADOR'`)) as { id: string }[])[0]!.id;
    await osDoisTerminam(
      evento,
      () => escalas.recalcularVagasDoTipo({ tipoEventoId: tipoId }, quem()),
      () => escalas.adicionarVagaManual({ eventoId: evento, funcaoId: treinador, quantidade: 1 }, quem()),
    );
  });

  it("recalcular e gerar vagas terminam, um espera, sem deadlock", async () => {
    const evento = await novoEvento("ASM_GERAR_TRAVA");
    await osDoisTerminam(
      evento,
      () => escalas.recalcularVagasDoTipo({ tipoEventoId: tipoId }, quem()),
      () => gerarVagasDoEvento(criarRepositorioVagas(banco.db, { usuarioId }), evento),
    );
  });

  it("recalcular e o resumo terminam, um espera, sem deadlock", async () => {
    const evento = await novoEvento("ASM_RESUMO_TRAVA");
    const versao = ((await banco.sql(
      `select to_char(atualizado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as versao from eventos.evento where id = $1`,
      [evento],
    )) as { versao: string }[])[0]!.versao;
    await osDoisTerminam(
      evento,
      () => escalas.recalcularVagasDoTipo({ tipoEventoId: tipoId }, quem()),
      () => salvarDadosDoEvento({ eventoId: evento, expectativaPublico: 80, pessoasNaFila: 10, atualizadoEm: versao }, quem().ator, agora),
    );
  });

  it("grava trim, maiúsculas e dedup, e recusa inválido, lixo e mais de 80", async () => {
    const antes = ((await banco.sql(`select funcoes_habilitadas from eventos.tipo_evento where id = $1`, [tipoId])) as { funcoes_habilitadas: string[] }[])[0]!.funcoes_habilitadas;
    try {
      await escalas.salvarFuncoesHabilitadas({ tipoEventoId: tipoId, codigos: [" dj ", "DJ", "dj"] }, quem());
      const gravada = ((await banco.sql(`select funcoes_habilitadas from eventos.tipo_evento where id = $1`, [tipoId])) as { funcoes_habilitadas: string[] }[])[0]!.funcoes_habilitadas;
      expect(gravada).toEqual(["DJ"]);

      await expect(escalas.salvarFuncoesHabilitadas({ tipoEventoId: tipoId, codigos: [] }, quem())).resolves.toMatchObject({ nome: expect.any(String) });
      const vazia = ((await banco.sql(`select funcoes_habilitadas from eventos.tipo_evento where id = $1`, [tipoId])) as { funcoes_habilitadas: string[] }[])[0]!.funcoes_habilitadas;
      expect(vazia).toEqual([]);

      await expect(escalas.salvarFuncoesHabilitadas({ tipoEventoId: tipoId, codigos: ["DJ", "!!!", ""] }, quem())).rejects.toThrow(MENSAGEM_LISTA_RECUSADA);
      await expect(escalas.salvarFuncoesHabilitadas({ tipoEventoId: tipoId, codigos: ["!!!", "", "  "] }, quem())).rejects.toThrow(MENSAGEM_LISTA_RECUSADA);
      const muitos = Array.from({ length: 81 }, (_, indice) => `F${String(indice).padStart(2, "0")}`);
      await expect(escalas.salvarFuncoesHabilitadas({ tipoEventoId: tipoId, codigos: muitos }, quem())).rejects.toThrow(MENSAGEM_LISTA_RECUSADA);

      const trilhas = (await banco.sql(
        `select acao, dados from eventos.registro_acao where entidade = 'TIPO_EVENTO' and entidade_id = $1 and acao = 'FUNCOES_DO_TIPO_RECUSADAS' order by criado_em`,
        [tipoId],
      )) as { acao: string; dados: Record<string, unknown> }[];
      expect(trilhas).toHaveLength(3);
      expect(trilhas[0]!.dados).toMatchObject({ recebidos: 3, invalidos: 2, inativos: 0, acimaDoLimite: 0 });
      expect(trilhas[1]!.dados).toMatchObject({ recebidos: 3, unicos: 2, invalidos: 2 });
      expect(trilhas[2]!.dados).toMatchObject({ recebidos: 81, unicos: 81, invalidos: 0, inativos: 81, acimaDoLimite: 1 });
      for (const trilha of trilhas) {
        expect(Object.values(trilha.dados).every((valor) => typeof valor === "number")).toBe(true);
        expect(JSON.stringify(trilha.dados)).not.toContain("!!!");
        expect(JSON.stringify(trilha.dados)).not.toContain("F00");
      }
      const ficouVazia = ((await banco.sql(`select funcoes_habilitadas from eventos.tipo_evento where id = $1`, [tipoId])) as { funcoes_habilitadas: string[] }[])[0]!.funcoes_habilitadas;
      expect(ficouVazia).toEqual([]);
    } finally {
      await banco.sql(`update eventos.tipo_evento set funcoes_habilitadas = $2::text[] where id = $1`, [tipoId, antes]);
    }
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
    let outroCheck: unknown;
    try {
      await banco.sql(`update eventos.evento set vagas_treinador = 0 where id = $1`, [eventoId]);
    } catch (capturado) {
      outroCheck = capturado;
    }
    expect(outroCheck).toMatchObject({ code: "23514" });
    expect(mensagemDaListaRecusada(outroCheck)).toBeNull();
  });
});
