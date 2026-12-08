import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { criarRepositorioSincronizacao, eventoDaTurma } from "@/modules/eventos";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";
import { turmaDeExemplo } from "@/test/turmas";

describe.skipIf(!TEST_DATABASE_URL)("sincronização não pisa no público marcado como manual", () => {
  let banco: BancoDeTeste;
  let tipoId: string;
  const agora = new Date("2026-10-26T15:00:00Z");

  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    await banco.sql(`insert into core.polo (codigo, nome) values ('AM', 'Manaus')`);
    tipoId = (await um(`select id from eventos.tipo_evento where sigla = 'CONF'`)).id as string;
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  async function gravar(turmaId: number, meta: number | null, inscritos: number) {
    const convertida = eventoDaTurma(turmaDeExemplo({ id: turmaId, meta, inscritos_ativos: inscritos }), "2026-10-26");
    if (!convertida.ok) throw new Error(convertida.motivo);
    return criarRepositorioSincronizacao(banco.db).salvarEventoDaTurma(convertida.evento, tipoId, agora, null);
  }

  const linha = (turmaId: number) =>
    um(
      `select expectativa_publico, publico_origem, meta_turma, atualizado_em::text as atualizado_em from eventos.evento where iam_control_turma_id = $1`,
      [turmaId],
    );

  const registrosDeOrigem = (turmaId: number) =>
    banco.sql(
      `select r.origem, r.dados from eventos.registro_acao r
         join eventos.evento e on e.id = r.evento_id
        where e.iam_control_turma_id = $1 and r.acao = 'DADOS_DO_EVENTO_ALTERADOS' and r.origem = 'SISTEMA'`,
      [turmaId],
    );

  it("MANUAL: não preenche o público vazio, não troca a origem e não registra a meta nova", async () => {
    await gravar(900, 300, 280);
    const antes = await linha(900);
    await banco.sql(`update eventos.evento set expectativa_publico = null, publico_origem = 'MANUAL' where iam_control_turma_id = 900`);
    const marcado = await linha(900);

    await gravar(900, 500, 900);

    const depois = await linha(900);
    expect(depois).toMatchObject({ expectativa_publico: null, publico_origem: "MANUAL", meta_turma: 500 });
    expect(depois.atualizado_em).toBe(marcado.atualizado_em);
    expect(depois.atualizado_em).toBe(antes.atualizado_em);
    expect(await registrosDeOrigem(900)).toEqual([]);
  });

  it("sem a marca MANUAL, o público vazio ainda recebe a sugestão e a origem não vira registro", async () => {
    await gravar(901, 300, 280);
    await banco.sql(`update eventos.evento set expectativa_publico = null where iam_control_turma_id = 901`);
    await gravar(901, 300, 280);
    expect(await linha(901)).toMatchObject({ expectativa_publico: 300, publico_origem: null, meta_turma: 300 });
    expect(await registrosDeOrigem(901)).toEqual([]);
  });

  it("a tela grava MANUAL enquanto a sync espera a linha: o público e a versão ficam os da tela", async () => {
    await gravar(903, 300, 280);
    await banco.sql(`update eventos.evento set expectativa_publico = null, publico_origem = null where iam_control_turma_id = 903`);
    const eventoId = (await um(`select id::text as id from eventos.evento where iam_control_turma_id = 903`)).id as string;
    const instanteDaTela = "2026-10-26T16:00:00.000Z";
    const tela = banco.dbComoPapel("app_eventos");
    const worker = banco.dbComoPapel("app_eventos_worker");
    let liberarTela = () => undefined as void;
    const telaPodeCommitar = new Promise<void>((resolve) => {
      liberarTela = resolve;
    });

    const gravacaoDaTela = tela.db.transaction(async (tx) => {
      await tx.execute(sql`
        update eventos.evento
           set expectativa_publico = 77,
               publico_origem = 'MANUAL',
               atualizado_em = ${instanteDaTela}::timestamptz
         where id = ${eventoId}::uuid
      `);
      await telaPodeCommitar;
    });

    const telaTravou = async () => {
      for (let tentativa = 0; tentativa < 400; tentativa += 1) {
        const espera = (await banco.sql(
          `select 1
             from pg_locks l
             join pg_stat_activity a on a.pid = l.pid
            where a.datname = current_database()
              and a.pid <> pg_backend_pid()
              and a.state = 'idle in transaction'
              and l.relation = 'eventos.evento'::regclass
              and l.granted
              and l.mode = 'RowExclusiveLock'
            limit 1`,
        )) as unknown[];
        if (espera.length > 0) return;
      }
      throw new Error("a tela não travou a linha");
    };
    const syncEsperaATela = async () => {
      for (let tentativa = 0; tentativa < 400; tentativa += 1) {
        const espera = (await banco.sql(
          `select 1
             from pg_stat_activity a
            where a.datname = current_database()
              and a.pid <> pg_backend_pid()
              and a.wait_event_type = 'Lock'
              and exists (
                select 1 from pg_stat_activity tela
                 where tela.state = 'idle in transaction'
                   and tela.pid = any (pg_blocking_pids(a.pid))
              )
            limit 1`,
        )) as unknown[];
        if (espera.length > 0) return;
      }
      throw new Error("a sincronização não esperou a trava da tela");
    };

    const sync = (async () => {
      await telaTravou();
      const convertida = eventoDaTurma(turmaDeExemplo({ id: 903, meta: 500, inscritos_ativos: 900 }), "2026-10-26");
      if (!convertida.ok) throw new Error(convertida.motivo);
      const gravacaoDaSync = criarRepositorioSincronizacao(worker.db).salvarEventoDaTurma(
        convertida.evento,
        tipoId,
        new Date("2026-10-26T18:00:00Z"),
        null,
      );
      await syncEsperaATela();
      liberarTela();
      return gravacaoDaSync;
    })();

    try {
      await Promise.all([gravacaoDaTela, sync]);
    } finally {
      liberarTela();
      await Promise.allSettled([gravacaoDaTela, sync]);
      await tela.encerrar();
      await worker.encerrar();
    }

    const depois = await linha(903);
    expect(depois).toMatchObject({ expectativa_publico: 77, publico_origem: "MANUAL", meta_turma: 500 });
    // `atualizado_em::text` sai no fuso da sessão. O instante é o da tela (16:00 UTC), não o da sync (18:00 UTC).
    const emUtc = (await um(
      `select to_char(atualizado_em at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as em
         from eventos.evento where iam_control_turma_id = 903`,
    )).em;
    expect(emUtc).toBe("2026-10-26T16:00:00.000Z");
    expect(await registrosDeOrigem(903)).toEqual([]);
  });

  it("público já preenchido e sem MANUAL continua o dele quando a meta muda", async () => {
    await gravar(902, 300, 280);
    await banco.sql(`update eventos.evento set expectativa_publico = 10 where iam_control_turma_id = 902`);
    await gravar(902, 800, 50);
    expect(await linha(902)).toMatchObject({ expectativa_publico: 10, publico_origem: null, meta_turma: 800 });
    expect(await registrosDeOrigem(902)).toEqual([]);
  });
});
