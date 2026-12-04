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

  it("público já preenchido e sem MANUAL continua o dele quando a meta muda", async () => {
    await gravar(902, 300, 280);
    await banco.sql(`update eventos.evento set expectativa_publico = 10 where iam_control_turma_id = 902`);
    await gravar(902, 800, 50);
    expect(await linha(902)).toMatchObject({ expectativa_publico: 10, publico_origem: null, meta_turma: 800 });
    expect(await registrosDeOrigem(902)).toEqual([]);
  });
});
