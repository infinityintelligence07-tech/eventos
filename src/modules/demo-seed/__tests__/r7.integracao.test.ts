import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { TurmaRecebida } from "@/core/integrations/iam-control";
import { sincronizarTurmas } from "@/jobs/sincronizar-turmas";
import { criarRepositorioVagas } from "@/modules/escala";
import { criarRepositorioSincronizacao } from "@/modules/eventos";
import { type BancoDeTeste, criarBancoDeTeste, desfazerFuncoesDa0021, TEST_DATABASE_URL } from "@/test/banco";
import { turmaDeExemplo } from "@/test/turmas";

import { limparDemo } from "../../../../scripts/demo/limpar";
import { semearDemo } from "../../../../scripts/demo/semear";

import { ATOR_DO_TESTE, marcarPrecheckEAmbiente, urlDaSessaoDoSeed } from "./preparo";

describe.skipIf(!TEST_DATABASE_URL)("R7: sync de turma casada com evento semeado", () => {
  let banco: BancoDeTeste;
  let worker: ReturnType<BancoDeTeste["dbComoPapel"]>;
  let url = "";
  let ator = "";
  let turmas: TurmaRecebida[] = [];

  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const sync = () =>
    sincronizarTurmas({
      iamControl: { listarTurmas: async () => ({ a_partir_de: "2026-09-26", ate: null, total: turmas.length, turmas }) },
      eventos: criarRepositorioSincronizacao(worker.db),
      vagas: criarRepositorioVagas(worker.db, { origem: "SISTEMA" }),
      agora: new Date("2026-12-08T15:00:00Z"),
    });
  const foto = async () =>
    ((await banco.sql(
      `select md5(coalesce(string_agg(linha, '|' order by linha), '')) as h from (
         select c::text as linha from eventos.convocacao c join eventos.seed_item s on s.tabela = 'convocacao' and s.pk = c.id and s.removido_em is null
         union all
         select p::text from eventos.pedido_sdc p join eventos.seed_item s on s.tabela = 'pedido_sdc' and s.pk = p.id and s.removido_em is null
         union all
         select m::text from eventos.mensagem m join eventos.seed_item s on s.tabela = 'mensagem' and s.pk = m.id and s.removido_em is null
         union all
         select t::text from eventos.trilha_escala t join eventos.seed_item s on s.tabela = 'trilha_escala' and s.pk = t.id and s.removido_em is null
       ) x`,
    )) as { h: string }[])[0]!.h;
  const historicoSobreDemo = async () =>
    ((await banco.sql(
      `select count(*)::int as n from eventos.registro_acao r
        where r.acao not like 'SEED_DEMO%'
          and r.entidade_id in (select pk from eventos.seed_item where removido_em is null and tabela not in ('voo_previsto', 'quarto_ocupante', 'disponibilidade', 'enquete_evento', 'evento', 'escala_confirmada'))`,
    )) as { n: number }[])[0]!.n;

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    await desfazerFuncoesDa0021(banco);
    worker = banco.dbComoPapel("app_eventos_worker");
    await marcarPrecheckEAmbiente(banco);
    const base = new URL(TEST_DATABASE_URL!);
    url = urlDaSessaoDoSeed(base.toString(), String((await um("select current_database() as n")).n));
    ator = ATOR_DO_TESTE;
    await banco.sql(`insert into core.usuario (id, email) values ($1, 'dono-r7@exemplo.test')`, [ator]);
    await banco.sql(`insert into core.polo (codigo, nome) values ('AM', 'Manaus')`);
    await banco.sql(`insert into eventos.local (nome, tipo, cidade, uf) values ('Hotel', 'HOTEL', 'Sao Paulo', 'SP')`);
    for (let i = 1; i <= 8; i += 1) {
      const pessoa = await um(`insert into core.pessoa (nome_completo, telefone) values ($1, '(11) 99999-0000') returning id`, [`Pessoa ${i}`]);
      await banco.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [pessoa.id]);
    }
  }, 120_000);

  afterAll(async () => {
    await worker?.encerrar();
    await banco?.encerrar();
  });

  it("data alterada, turma cancelada e saída da lista não mudam linhas do manifesto", async () => {
    turmas = [turmaDeExemplo()];
    await sync();
    await banco.sql(`update eventos.evento set status_escala = 'APROVADA', aprovado_em = now() where iam_control_turma_id = 501`);
    const semeado = await semearDemo({ url, alvo: "local", atorUsuarioId: ator });
    expect(semeado.inseridos).toBeGreaterThan(0);
    const antes = await foto();

    turmas = [turmaDeExemplo({ data_inicio: "2026-12-19", data_final: "2026-12-21" })];
    await sync();
    expect(await foto()).toBe(antes);
    expect(await historicoSobreDemo()).toBe(0);

    turmas = [turmaDeExemplo({ data_inicio: "2026-12-19", data_final: "2026-12-21", excluida_em: "2026-12-08T18:00:00Z" })];
    await sync();
    expect(await foto()).toBe(antes);
    expect(await historicoSobreDemo()).toBe(0);

    turmas = [];
    await sync();
    expect(await foto()).toBe(antes);
    expect(await historicoSobreDemo()).toBe(0);

    const limpo = await limparDemo({ url, alvo: "local", atorUsuarioId: ator, aplicar: true });
    expect(limpo.removidos).toBe(semeado.inseridos);
  });
});
