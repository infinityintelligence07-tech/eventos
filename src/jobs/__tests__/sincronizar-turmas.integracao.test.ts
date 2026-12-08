import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { TurmaRecebida } from "@/core/integrations/iam-control";
import { criarRepositorioVagas, HORARIO_PADRAO } from "@/modules/escala";
import { criarRepositorioSincronizacao } from "@/modules/eventos";
import { type BancoDeTeste, criarBancoDeTeste, desfazerFuncoesDa0021, TEST_DATABASE_URL } from "@/test/banco";
import { turmaDeExemplo } from "@/test/turmas";

import { sincronizarTurmas } from "../sincronizar-turmas";

type Vaga = { funcao: string; quantidade: number; data: string; hora_inicio: string; hora_fim: string; origem: string };

describe.skipIf(!TEST_DATABASE_URL)("sincronização de turmas no Postgres (GH + Eventos)", () => {
  let banco: BancoDeTeste;
  // Toda a sincronização roda com o papel app_eventos_worker (0009): os grants e as políticas dele têm de bastar.
  let worker: ReturnType<BancoDeTeste["dbComoPapel"]>;
  let turmas: TurmaRecebida[] = [];

  const sincronizar = (agora = "2026-10-26T15:00:00Z") =>
    sincronizarTurmas({
      iamControl: { listarTurmas: async () => ({ a_partir_de: "2026-09-26", ate: null, total: turmas.length, turmas }) },
      eventos: criarRepositorioSincronizacao(worker.db),
      vagas: criarRepositorioVagas(worker.db, { origem: "SISTEMA" }),
      agora: new Date(agora),
    });

  const evento = async (turmaId: number) =>
    (
      (await banco.sql(
        `select e.*, t.sigla as tipo, p.codigo as polo, l.nome as local_nome, l.uf as local_uf
           from eventos.evento e
           left join eventos.tipo_evento t on t.id = e.tipo_evento_id
           left join core.polo p on p.id = e.polo_id
           left join eventos.local l on l.id = e.local_id
          where e.iam_control_turma_id = $1`,
        [turmaId],
      )) as Record<string, unknown>[]
    )[0]!;

  const versoes = async (turmaId: number) =>
    (
      (await banco.sql(
        `select atualizado_em::text as atualizado_em, sincronizado_em::text as sincronizado_em, alunos_confirmados
           from eventos.evento where iam_control_turma_id = $1`,
        [turmaId],
      )) as { atualizado_em: string; sincronizado_em: string; alunos_confirmados: number | null }[]
    )[0]!;

  const vagas = async (turmaId: number) =>
    (await banco.sql(
      `select f.codigo as funcao, s.quantidade_vagas as quantidade, s.data::text as data,
              s.hora_inicio, s.hora_fim, s.origem
         from eventos.escala s
         join eventos.funcao f on f.id = s.funcao_id
         join eventos.evento e on e.id = s.evento_id
        where e.iam_control_turma_id = $1 and s.deleted_at is null
        order by f.codigo`,
      [turmaId],
    )) as Vaga[];

  const quantidades = async (turmaId: number) =>
    Object.fromEntries((await vagas(turmaId)).map((vaga) => [vaga.funcao, vaga.quantidade]));

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    // As funções de exemplo destes testes (Pai / mãe, Trainee de líder...) saíram na 0021: voltam só aqui.
    await desfazerFuncoesDa0021(banco);
    worker = banco.dbComoPapel("app_eventos_worker");
    await banco.sql(`insert into core.polo (codigo, nome) values ('AM', 'Manaus')`);
  }, 60_000);

  afterAll(async () => {
    await worker?.encerrar();
    await banco?.encerrar();
  });

  it("o papel do worker só alcança o que a sincronização usa", async () => {
    const negado = /permission denied/;
    const comoWorker = (texto: string) => banco.comoPapel("app_eventos_worker", texto);
    await comoWorker("select sigla from eventos.tipo_evento");
    await comoWorker("select codigo from core.polo");
    await expect(comoWorker("delete from eventos.evento")).rejects.toThrow(negado);
    await expect(comoWorker("delete from eventos.escala")).rejects.toThrow(negado);
    await expect(comoWorker("update eventos.convocacao set status = 'CANCELADA'")).rejects.toThrow(negado);
    await expect(comoWorker("update eventos.tipo_evento set regra_vagas = '{}'")).rejects.toThrow(negado);
    await expect(comoWorker("select * from eventos.registro_acao")).rejects.toThrow(negado);
    await expect(comoWorker("select * from eventos.solicitacao_custo")).rejects.toThrow(negado);
    await expect(comoWorker("select 1 as ok from eventos.pessoa_evento")).rejects.toThrow(negado);
    await expect(comoWorker("select 1 as ok from eventos.pessoa_funcao")).rejects.toThrow(negado);
    await expect(comoWorker("delete from eventos.pessoa_evento")).rejects.toThrow(negado);
    await expect(comoWorker("delete from eventos.pessoa_funcao")).rejects.toThrow(negado);
    await expect(comoWorker("insert into core.usuario (email) values ('x@exemplo.test')")).rejects.toThrow(negado);
    await expect(comoWorker("update core.pessoa set nome_completo = 'x'")).rejects.toThrow(negado);
    await expect(comoWorker("select nome_completo from core.pessoa")).rejects.toThrow(negado);
    await expect(comoWorker("select * from sensivel.pessoa_dado_sensivel")).rejects.toThrow(negado);
  });

  it("cria o evento, o local e as vagas da regra em rascunho", async () => {
    turmas = [turmaDeExemplo()];
    const resumo = await sincronizar();

    expect(resumo).toMatchObject({ criados: 1, atualizados: 0, falhas: [], polosNaoEncontrados: [] });
    expect(await evento(501)).toMatchObject({
      tipo: "CONF",
      codigo: "CONF_AM_60",
      edicao: "60",
      nome: "Confronto · ed. 60 · Manaus",
      status: "PLANEJADO",
      status_escala: "RASCUNHO",
      expectativa_publico: 300,
      pessoas_na_fila: null,
      polo: "AM",
      local_nome: "Centro de Convenções Vasco Vasques",
      local_uf: "AM",
    });
    // Pai/mãe espera o número de pessoas na fila.
    expect(await quantidades(501)).toEqual({ LIDER: 12, DJ: 1, SOCIAL_MEDIA: 1, FOTOGRAFO: 1, CAMARIM: 1 });
    expect((await vagas(501))[0]).toMatchObject({
      data: "2026-12-12",
      hora_inicio: HORARIO_PADRAO.inicio,
      hora_fim: HORARIO_PADRAO.fim,
      origem: "REGRA",
    });
  });

  it("rodar de novo não duplica nada nem renova a versão do evento", async () => {
    const antes = await versoes(501);
    const resumo = await sincronizar("2026-10-26T15:30:00Z");
    expect(resumo).toMatchObject({ criados: 0, atualizados: 0, semMudanca: 1 });
    const depois = await versoes(501);
    // A tela compara atualizado_em para aceitar o que o time salvou: sem mudança na turma, ele não pode andar.
    expect(depois.atualizado_em).toBe(antes.atualizado_em);
    expect(depois.sincronizado_em).not.toBe(antes.sincronizado_em);
    expect(resumo.vagas.SEM_MUDANCA).toBe(1);
    expect(await banco.sql(`select count(*)::int as n from eventos.local`)).toEqual([{ n: 1 }]);
    expect(Object.keys(await quantidades(501))).toHaveLength(5);
  });

  it("confirmados novos são gravados sem renovar a versão; mudança de data renova", async () => {
    const antes = await versoes(501);
    turmas = [turmaDeExemplo({ confirmados: 87 })];
    expect(await sincronizar("2026-10-26T16:00:00Z")).toMatchObject({ atualizados: 1, semMudanca: 0 });
    const comConfirmados = await versoes(501);
    expect(comConfirmados.alunos_confirmados).toBe(87);
    expect(comConfirmados.atualizado_em).toBe(antes.atualizado_em);

    turmas = [turmaDeExemplo({ confirmados: 87, data_final: "2026-12-14" })];
    expect(await sincronizar("2026-10-26T16:30:00Z")).toMatchObject({ atualizados: 1, semMudanca: 0 });
    expect((await versoes(501)).atualizado_em).not.toBe(antes.atualizado_em);
    turmas = [turmaDeExemplo()];
    await sincronizar("2026-10-26T17:00:00Z");
  });

  it("respeita o que o time editou e recalcula as vagas da regra", async () => {
    await banco.sql(
      `update eventos.evento set expectativa_publico = 350, pessoas_na_fila = 95 where iam_control_turma_id = 501`,
    );
    // Ajuste manual do time: não pode ser desfeito pela regra.
    await banco.sql(
      `insert into eventos.escala (evento_id, funcao_id, data, hora_inicio, hora_fim, quantidade_vagas, status, origem)
       select e.id, f.id, '2026-12-12', '07:00', '19:00', 2, 'ABERTA', 'MANUAL'
         from eventos.evento e, eventos.funcao f
        where e.iam_control_turma_id = 501 and f.codigo = 'PALCO'`,
    );
    turmas = [turmaDeExemplo({ meta: 420, data_final: "2026-12-16" })];

    await sincronizar();

    const atualizado = await evento(501);
    expect(atualizado.expectativa_publico).toBe(350);
    expect((atualizado.fim as Date).toISOString()).toBe("2026-12-17T02:59:59.000Z");
    expect(await quantidades(501)).toEqual({
      LIDER: 14,
      PAI_MAE: 7,
      DJ: 1,
      SOCIAL_MEDIA: 1,
      FOTOGRAFO: 1,
      CAMARIM: 1,
      PALCO: 2,
    });
  });

  it("código repetido fica em branco e é avisado", async () => {
    turmas = [turmaDeExemplo(), turmaDeExemplo({ id: 777, data_inicio: "2027-01-10", data_final: "2027-01-12" })];
    const resumo = await sincronizar();
    expect(resumo.codigosEmConflito).toEqual([{ iamControlTurmaId: 777, codigo: "CONF_AM_60" }]);
    expect((await evento(777)).codigo).toBeNull();
    expect((await evento(501)).codigo).toBe("CONF_AM_60");
  });

  it("escala aprovada não é recalculada", async () => {
    await banco.sql(
      `update eventos.evento set status_escala = 'APROVADA', aprovado_em = now(), pessoas_na_fila = 150
        where iam_control_turma_id = 501`,
    );
    const resumo = await sincronizar();
    expect(resumo.vagas.ESCALA_APROVADA).toBe(1);
    expect((await quantidades(501)).PAI_MAE).toBe(7);
  });

  it("turma excluída no IAM Control cancela o evento sem apagar a escala", async () => {
    turmas = [turmaDeExemplo({ id: 777, data_inicio: "2027-01-10", excluida_em: "2026-10-25T10:00:00Z" })];
    const antes = await quantidades(777);
    const resumo = await sincronizar();
    expect(resumo.vagas.EVENTO_ENCERRADO).toBe(1);
    expect((await evento(777)).status).toBe("CANCELADO");
    expect(await quantidades(777)).toEqual(antes);
  });

  it("evento apagado no Eventos não volta", async () => {
    await banco.sql(`update eventos.evento set deleted_at = now() where iam_control_turma_id = 777`);
    turmas = [turmaDeExemplo({ id: 777, data_inicio: "2027-01-10" })];
    const resumo = await sincronizar();
    expect(resumo.ignoradosExcluidos).toBe(1);
    expect((await evento(777)).status).toBe("CANCELADO");
  });

  it("turma remarcada: o código passa da cancelada para a ativa, sem aviso", async () => {
    turmas = [
      turmaDeExemplo({ status_evento: "CANCELADA" }),
      turmaDeExemplo({ id: 888, data_inicio: "2026-12-19", data_final: "2026-12-21" }),
    ];
    const resumo = await sincronizar();
    expect(resumo.codigosEmConflito).toEqual([]);
    expect((await evento(501)).codigo).toBeNull();
    expect((await evento(888)).codigo).toBe("CONF_AM_60");

    const denovo = await sincronizar();
    expect(denovo.codigosEmConflito).toEqual([]);
    expect((await evento(501)).codigo).toBeNull();
    expect((await evento(888)).codigo).toBe("CONF_AM_60");
  });

  it("data alterada, cancelamento e volta chamam a exceção na transação que grava o evento; se ela falha, nada é gravado", async () => {
    const chamadas: { codigo: string | null; data: unknown; cancelou: boolean; voltou: boolean }[] = [];
    const comExcecao = (agora: string, falhar = false) =>
      sincronizarTurmas({
        iamControl: { listarTurmas: async () => ({ a_partir_de: "2026-09-26", ate: null, total: turmas.length, turmas }) },
        eventos: criarRepositorioSincronizacao(worker.db),
        vagas: criarRepositorioVagas(worker.db, { origem: "SISTEMA" }),
        agora: new Date(agora),
        aoMudarOEvento: async (tx, eventoId, excecao) => {
          if (falhar) throw new Error("a marca dos pedidos falhou");
          // A transação já enxerga a data nova do evento.
          const { rows } = await tx.execute<{ inicio: string }>(sql`select (inicio at time zone 'America/Sao_Paulo')::date::text as inicio from eventos.evento where id = ${eventoId}`);
          chamadas.push({ codigo: excecao.codigo, data: excecao.data && { ...excecao.data, noBanco: rows[0]!.inicio }, cancelou: excecao.cancelou, voltou: excecao.voltou });
        },
      });
    const dia = async () => ((await banco.sql(`select (inicio at time zone 'America/Sao_Paulo')::date::text as inicio, status from eventos.evento where iam_control_turma_id = 888`)) as { inicio: string; status: string }[])[0]!;

    // Sem mudança de dia: nada é chamado.
    turmas = [turmaDeExemplo({ id: 888, data_inicio: "2026-12-19", data_final: "2026-12-21" })];
    expect((await comExcecao("2026-10-27T15:00:00Z")).excecoes).toEqual({ datasAlteradas: 0, cancelados: 0, reativados: 0 });
    expect(chamadas).toEqual([]);

    // A exceção falha: a turma entra em falhas e a data antiga continua gravada, para a próxima rodada tentar de novo.
    turmas = [turmaDeExemplo({ id: 888, data_inicio: "2026-12-26", data_final: "2026-12-28" })];
    const comFalha = await comExcecao("2026-10-27T15:30:00Z", true);
    expect(comFalha.falhas).toEqual([{ iamControlTurmaId: 888, codigo: "desconhecido", constraint: "desconhecida" }]);
    expect(JSON.stringify(comFalha.falhas)).not.toContain("a marca dos pedidos falhou");
    expect(comFalha.excecoes.datasAlteradas).toBe(0);
    expect(await dia()).toEqual({ inicio: "2026-12-19", status: "PLANEJADO" });

    expect((await comExcecao("2026-10-27T16:00:00Z")).excecoes).toEqual({ datasAlteradas: 1, cancelados: 0, reativados: 0 });
    expect(chamadas).toEqual([{ codigo: "CONF_AM_60", data: { de: { inicio: "2026-12-19", fim: "2026-12-21" }, para: { inicio: "2026-12-26", fim: "2026-12-28" }, noBanco: "2026-12-26" }, cancelou: false, voltou: false }]);
    expect(await dia()).toEqual({ inicio: "2026-12-26", status: "PLANEJADO" });
    // A rodada seguinte, igual, não repete a exceção.
    expect((await comExcecao("2026-10-27T16:30:00Z")).excecoes.datasAlteradas).toBe(0);
    expect(chamadas).toHaveLength(1);

    turmas = [turmaDeExemplo({ id: 888, data_inicio: "2026-12-26", data_final: "2026-12-28", status_evento: "CANCELADA" })];
    expect((await comExcecao("2026-10-27T17:00:00Z")).excecoes).toEqual({ datasAlteradas: 0, cancelados: 1, reativados: 0 });
    turmas = [turmaDeExemplo({ id: 888, data_inicio: "2026-12-26", data_final: "2026-12-28" })];
    expect((await comExcecao("2026-10-27T17:30:00Z")).excecoes).toEqual({ datasAlteradas: 0, cancelados: 0, reativados: 1 });
    expect(chamadas.slice(1).map(({ cancelou, voltou, data }) => ({ cancelou, voltou, data }))).toEqual([
      { cancelou: true, voltou: false, data: null },
      { cancelou: false, voltou: true, data: null },
    ]);
  });

  it("turma de mentoria que já tinha virado evento: o evento vazio sai das telas; o que o time já usou fica", async () => {
    // Duas turmas com data normal viram evento, como a mentoria do Liberty virou antes desta regra.
    const liberty = { id: 12, nome: "Liberty", sigla: "", tipo_evento: false, tipo_palestra: false };
    turmas = [
      turmaDeExemplo({ id: 193, edicao: "", data_inicio: "2026-11-01", data_final: "2026-11-30", treinamento: liberty }),
      turmaDeExemplo({ id: 194, edicao: "", data_inicio: "2026-11-01", data_final: "2026-11-30", treinamento: liberty }),
    ];
    expect(await sincronizar("2026-10-28T15:00:00Z")).toMatchObject({ criados: 2 });
    // Na 194 o time já pôs alguém na escala.
    const usado = await evento(194);
    const [linha] = (await banco.sql(
      `insert into eventos.escala (evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status) values ($1, '2026-11-01', '08:00', '18:00', 1, 'ABERTA') returning id`,
      [usado.id],
    )) as { id: string }[];
    const [pessoa] = (await banco.sql(`insert into core.pessoa (nome_completo) values ('Pessoa da Mentoria') returning id`)) as { id: string }[];
    await banco.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [pessoa!.id]);
    await banco.sql(`insert into eventos.convocacao (escala_id, pessoa_id, status) values ($1, $2, 'ACEITA')`, [linha!.id, pessoa!.id]);

    // No IAM Control as duas passam a terminar em 31/12/2999: são a turma de mentoria, sem fim.
    turmas = turmas.map((turma) => ({ ...turma, data_inicio: "2026-01-01", data_final: "2999-12-31" }));
    const resumo = await sincronizar("2026-10-28T15:30:00Z");
    expect(resumo.ignoradas).toEqual([
      { iamControlTurmaId: 193, motivo: "TURMA_DE_CONTROLE", treinamento: "Liberty" },
      { iamControlTurmaId: 194, motivo: "TURMA_DE_CONTROLE", treinamento: "Liberty" },
    ]);
    expect(resumo.eventosDeControle).toEqual({ removidos: 1, comTrabalho: [194] });
    expect(resumo.falhas).toEqual([]);

    const removido = await evento(193);
    expect(removido.deleted_at).not.toBeNull();
    expect(removido.codigo).toBeNull();
    // A data que estava gravada não é trocada pela de 2999: o evento só sai das telas.
    expect(String(removido.inicio)).toContain("2026");
    expect((await evento(194)).deleted_at).toBeNull();
    expect(await banco.sql(`select origem, acao, dados->>'motivo' as motivo, (dados->>'iamControlTurmaId')::int as turma from eventos.registro_acao where entidade = 'EVENTO' and entidade_id = $1`, [removido.id])).toEqual([
      { origem: "SISTEMA", acao: "EVENTO_REMOVIDO", motivo: "TURMA_DE_CONTROLE", turma: 193 },
    ]);

    // A rodada seguinte não remove de novo nem registra de novo.
    expect((await sincronizar("2026-10-28T16:00:00Z")).eventosDeControle).toEqual({ removidos: 0, comTrabalho: [194] });
    expect(await banco.sql(`select 1 from eventos.registro_acao where acao = 'EVENTO_REMOVIDO'`)).toHaveLength(1);
  });
});
