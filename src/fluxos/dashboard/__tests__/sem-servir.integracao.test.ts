import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type * as Base from "@/fluxos/_base";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { quemEstaHaEventosSeguidosSemServir, type EventoDaSequencia, type PessoaDaSequencia, type ServicoNaSequencia } from "@/modules/indicadores";

import { carregarDashboardDoStaff } from "..";

const teste = vi.hoisted(() => ({ banco: null as BancoDeTeste | null, comoLeitura: null as Base.Db | null }));
vi.mock("@/fluxos/_base", async (importOriginal) => {
  const real = await importOriginal<typeof Base>();
  return { ...real, bancoParaLeitura: async () => teste.comoLeitura ?? teste.banco!.db };
});

describe.skipIf(!TEST_DATABASE_URL)("sequência sem servir na Dashboard do staff", () => {
  // 30/11/2026, meio-dia em São Paulo. O banco é o do TEST_DATABASE_URL (nesta VM, só o local da porta 55432).
  const agora = new Date("2026-11-30T15:00:00Z");
  const pessoas: Record<string, string> = {};
  const oraclePessoas: PessoaDaSequencia[] = [];
  const oracleEventos: EventoDaSequencia[] = [];
  const oracleServiram: ServicoNaSequencia[] = [];

  const um = async (texto: string, params: unknown[] = []) => ((await teste.banco!.sql(texto, params)) as Record<string, string>[])[0]!;

  async function staff(
    nome: string,
    { polo, ativo = true, funcao = "STAFF", nomeSocial, nomeCompleto }: { polo?: string; ativo?: boolean; funcao?: string; nomeSocial?: string; nomeCompleto?: string } = {},
  ): Promise<string> {
    const completo = nomeCompleto ?? nome;
    const { id } = await um(`insert into core.pessoa (nome_completo, nome_social, ativo) values ($1, $2, $3) returning id`, [completo, nomeSocial ?? null, ativo]);
    await teste.banco!.sql(`insert into eventos.pessoa_evento (pessoa_id, polo_id) values ($1, $2)`, [id, polo ?? null]);
    await teste.banco!.sql(`insert into eventos.pessoa_funcao (pessoa_id, funcao_id) select $1, id from eventos.funcao where codigo = $2`, [id, funcao]);
    pessoas[nome] = id!;
    if (ativo) oraclePessoas.push({ pessoaId: id!, nome: nomeSocial?.trim() || completo, poloDoCadastroId: polo ?? null, poloDoVinculoId: null });
    return id!;
  }

  async function evento(codigo: string, inicio: string, { polo, status = "PLANEJADO" }: { polo?: string; status?: string } = {}): Promise<string> {
    return (
      await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, polo_id, tipo_evento_id)
         select $1, $1, $2::timestamptz, $2::timestamptz + interval '1 day', $3, $4, (select id from eventos.tipo_evento where sigla = 'ASM')
         returning id`,
        [codigo, inicio, status, polo ?? null],
      )
    ).id!;
  }

  async function escala(eventoId: string): Promise<string> {
    return (
      await um(
        `insert into eventos.escala (evento_id, funcao_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
         select $1, (select id from eventos.funcao where codigo = 'STAFF'), (e.inicio at time zone 'America/Sao_Paulo')::date, '08:00', '18:00', 1, 'ABERTA'
         from eventos.evento e where e.id = $1
         returning id`,
        [eventoId],
      )
    ).id!;
  }

  function registrarEvento(id: string, inicio: string, polo: string | null, cancelado: boolean, apagado: boolean) {
    if (!apagado) oracleEventos.push({ id, poloId: polo, inicio, cancelado });
  }

  const convocar = async (eventoId: string, nome: string, status = "ACEITA") => {
    const escalaId = await escala(eventoId);
    await teste.banco!.sql(`insert into eventos.convocacao (escala_id, pessoa_id, status, principal) values ($1, $2, $3, true)`, [escalaId, pessoas[nome], status]);
    if (status === "ACEITA") oracleServiram.push({ pessoaId: pessoas[nome]!, eventoId });
  };

  beforeAll(async () => {
    teste.banco = await criarBancoDeTeste();
    const americana = (await um(`insert into core.polo (codigo, nome) values ('AM', 'Americana') returning id`)).id!;
    const portoAlegre = (await um(`insert into core.polo (codigo, nome) values ('POA', 'Porto Alegre') returning id`)).id!;

    await staff("Lia", { polo: americana, funcao: "DJ" });
    await staff("Caio", { polo: americana });
    await staff("Nara", { polo: americana });
    await staff("Bia", { polo: portoAlegre });
    await staff("Otto");
    await staff("Sem");
    await staff("Sol", { polo: americana, nomeCompleto: "Solene Civil", nomeSocial: "Sol Social" });
    await staff("Nia", { polo: americana });
    await staff("Rui", { polo: americana });
    await staff("Inativa", { polo: americana, ativo: false });
    await teste.banco.sql(`insert into core.vinculo (pessoa_id, tipo, polo_id, data_inicio, status) values ($1, 'STAFF', $2, '2024-01-01', 'ATIVO')`, [pessoas.Otto, portoAlegre]);
    oraclePessoas.find((pessoa) => pessoa.pessoaId === pessoas.Otto)!.poloDoVinculoId = portoAlegre;
    // Bia tem polo no cadastro (POA) e outro no vínculo (AM): vale o do cadastro.
    await teste.banco.sql(`insert into core.vinculo (pessoa_id, tipo, polo_id, data_inicio, status) values ($1, 'STAFF', $2, '2024-01-01', 'ATIVO')`, [pessoas.Bia, americana]);

    const registrar = async (codigo: string, inicio: string, polo: string | null, status = "PLANEJADO", apagado = false) => {
      const id = await evento(codigo, inicio, { polo: polo ?? undefined, status });
      if (apagado) await teste.banco!.sql(`update eventos.evento set deleted_at = now() where id = $1`, [id]);
      registrarEvento(id, inicio, polo, status === "CANCELADO", apagado);
      return id;
    };
    const velho = await registrar("AM_VELHO", "2024-06-01T15:00:00Z", americana);
    const serviu = await registrar("AM_SERVIU", "2026-06-01T15:00:00Z", americana);
    const cancelado = await registrar("AM_CANCELADO", "2026-07-01T15:00:00Z", americana, "CANCELADO");
    const falta = await registrar("AM_FALTA", "2026-09-01T15:00:00Z", americana);
    await registrar("AM_APAGADO", "2026-10-01T15:00:00Z", americana, "PLANEJADO", true);
    const futuro = await registrar("AM_FUTURO", "2026-12-15T15:00:00Z", americana);
    await registrar("MC_AM", "2025-03-01T15:00:00Z", americana);
    await teste.banco.sql(`update eventos.evento set tipo_evento_id = (select id from eventos.tipo_evento where sigla = 'MC') where codigo = 'MC_AM'`);
    await registrar("POA_1", "2026-08-01T15:00:00Z", portoAlegre);
    await registrar("POA_2", "2026-10-01T15:00:00Z", portoAlegre);

    await convocar(serviu, "Caio");
    await convocar(serviu, "Otto");
    await convocar(serviu, "Nia", "CONVIDADA");
    await convocar(cancelado, "Caio");
    await convocar(falta, "Nara");
    await convocar(falta, "Bia");
    await convocar(falta, "Nia", "SUGERIDA");
    await convocar(velho, "Rui");
    await convocar(futuro, "Lia");
    await convocar(futuro, "Caio");
  }, 60_000);

  afterAll(async () => {
    await teste.banco?.encerrar();
  });

  const resumo = (dashboard: Awaited<ReturnType<typeof carregarDashboardDoStaff>>) =>
    dashboard.semServir.map((pessoa) => [pessoa.nome, pessoa.eventosSemServir, pessoa.ultimoServico]);

  it("mostra a sequência do polo, ignora cancelado, apagado e futuro, e não segue o período", async () => {
    const dashboard = await carregarDashboardDoStaff({}, agora);

    // Lia (AM) nunca serviu no que já aconteceu: 2024 + junho + setembro. Cancelado, apagado e futuro ficam de fora.
    // Bia vale o polo do cadastro (POA), não o do vínculo, e o serviço em Americana não conta.
    // Otto não tem polo no cadastro: vale o do vínculo (POA). O serviço em Americana não vira último serviço.
    const oracle = quemEstaHaEventosSeguidosSemServir(oraclePessoas, oracleEventos, oracleServiram, agora);
    expect(dashboard.semServir).toEqual(oracle);
    expect(dashboard.totalSemServir).toBe(oracle.length);
    expect(resumo(dashboard)).toEqual([
      ["Lia", 4, null],
      ["Nia", 4, null],
      ["Sol Social", 4, null],
      ["Rui", 3, "2024-06-01"],
      ["Bia", 2, null],
      ["Otto", 2, null],
    ]);
    expect(JSON.stringify(dashboard.semServir)).not.toContain("Solene Civil");
    expect(JSON.stringify(dashboard.semServir)).not.toContain("poloNome");
    expect(JSON.stringify(dashboard.semServir)).not.toContain("funcoes");
    expect(JSON.stringify(dashboard.semServir)).not.toContain("AM_CANCELADO");
    expect(JSON.stringify(dashboard.semServir)).not.toContain("AM_FUTURO");
    expect(dashboard.pessoas.some((pessoa) => pessoa.nome === "Caio")).toBe(true);
    expect(dashboard.pessoas.some((pessoa) => pessoa.nome === "Inativa")).toBe(false);
    expect(dashboard.totalDoStaff).toBe(9);
    expect(Object.keys(dashboard.semServir[0]!).sort()).toEqual(["eventosSemServir", "nome", "pessoaId", "ultimoServico"]);

    // 2024 está fora de "este ano" e dos últimos 12 meses. A sequência não muda.
    expect(resumo(await carregarDashboardDoStaff({ periodo: "este-ano" }, agora))).toEqual(resumo(dashboard));
    expect(resumo(await carregarDashboardDoStaff({ polo: "POA" }, agora))).toEqual([
      ["Bia", 2, null],
      ["Otto", 2, null],
    ]);
    expect(resumo(await carregarDashboardDoStaff({ funcao: "DJ" }, agora))).toEqual([["Lia", 4, null]]);
    // A busca filtra a tabela, não este bloco.
    expect(resumo(await carregarDashboardDoStaff({ busca: "Lia" }, agora))).toEqual(resumo(dashboard));
  });

  it("a leitura roda com o papel de leitura da produção (app_eventos_leitura)", async () => {
    const leitura = teste.banco!.dbComoPapel("app_eventos_leitura");
    teste.comoLeitura = leitura.db;
    try {
      expect((await carregarDashboardDoStaff({}, agora)).semServir).toHaveLength(6);
    } finally {
      teste.comoLeitura = null;
      await leitura.encerrar();
    }
  });
});
