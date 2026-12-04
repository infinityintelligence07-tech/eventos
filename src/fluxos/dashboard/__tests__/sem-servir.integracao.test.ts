import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type * as Base from "@/fluxos/_base";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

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

  const um = async (texto: string, params: unknown[] = []) => ((await teste.banco!.sql(texto, params)) as Record<string, string>[])[0]!;

  async function staff(nome: string, { polo, ativo = true, funcao = "STAFF" }: { polo?: string; ativo?: boolean; funcao?: string } = {}): Promise<string> {
    const { id } = await um(`insert into core.pessoa (nome_completo, ativo) values ($1, $2) returning id`, [nome, ativo]);
    await teste.banco!.sql(`insert into eventos.pessoa_evento (pessoa_id, polo_id) values ($1, $2)`, [id, polo ?? null]);
    await teste.banco!.sql(`insert into eventos.pessoa_funcao (pessoa_id, funcao_id) select $1, id from eventos.funcao where codigo = $2`, [id, funcao]);
    pessoas[nome] = id!;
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

  const convocar = async (eventoId: string, nome: string) => {
    const escalaId = await escala(eventoId);
    await teste.banco!.sql(`insert into eventos.convocacao (escala_id, pessoa_id, status, principal) values ($1, $2, 'ACEITA', true)`, [escalaId, pessoas[nome]]);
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
    await staff("Inativa", { polo: americana, ativo: false });
    await teste.banco.sql(`insert into core.vinculo (pessoa_id, tipo, polo_id, data_inicio, status) values ($1, 'STAFF', $2, '2024-01-01', 'ATIVO')`, [pessoas.Otto, portoAlegre]);
    // Bia tem polo no cadastro (POA) e outro no vínculo (AM): vale o do cadastro.
    await teste.banco.sql(`insert into core.vinculo (pessoa_id, tipo, polo_id, data_inicio, status) values ($1, 'STAFF', $2, '2024-01-01', 'ATIVO')`, [pessoas.Bia, americana]);

    await evento("AM_VELHO", "2024-06-01T15:00:00Z", { polo: americana });
    const serviu = await evento("AM_SERVIU", "2026-06-01T15:00:00Z", { polo: americana });
    const cancelado = await evento("AM_CANCELADO", "2026-07-01T15:00:00Z", { polo: americana, status: "CANCELADO" });
    const falta = await evento("AM_FALTA", "2026-09-01T15:00:00Z", { polo: americana });
    const apagado = await evento("AM_APAGADO", "2026-10-01T15:00:00Z", { polo: americana });
    const futuro = await evento("AM_FUTURO", "2026-12-15T15:00:00Z", { polo: americana });
    await evento("POA_1", "2026-08-01T15:00:00Z", { polo: portoAlegre });
    await evento("POA_2", "2026-10-01T15:00:00Z", { polo: portoAlegre });
    await teste.banco.sql(`update eventos.evento set deleted_at = now() where id = $1`, [apagado]);

    await convocar(serviu, "Caio");
    await convocar(serviu, "Otto");
    await convocar(cancelado, "Caio");
    await convocar(falta, "Nara");
    await convocar(falta, "Bia");
    await convocar(futuro, "Lia");
    await convocar(futuro, "Caio");
  }, 60_000);

  afterAll(async () => {
    await teste.banco?.encerrar();
  });

  const resumo = (dashboard: Awaited<ReturnType<typeof carregarDashboardDoStaff>>) =>
    dashboard.semServir.map((pessoa) => [pessoa.nome, pessoa.eventosSemServir, pessoa.ultimoServico, pessoa.poloNome]);

  it("mostra a sequência do polo, ignora cancelado, apagado e futuro, e não segue o período", async () => {
    const dashboard = await carregarDashboardDoStaff({}, agora);

    // Lia (AM) nunca serviu no que já aconteceu: 2024 + junho + setembro. Cancelado, apagado e futuro ficam de fora.
    // Bia vale o polo do cadastro (POA), não o do vínculo, e o serviço em Americana não conta.
    // Otto não tem polo no cadastro: vale o do vínculo (POA). O serviço em Americana não vira último serviço.
    expect(resumo(dashboard)).toEqual([
      ["Lia", 3, null, "Americana"],
      ["Bia", 2, null, "Porto Alegre"],
      ["Otto", 2, null, "Porto Alegre"],
    ]);
    expect(dashboard.pessoas.some((pessoa) => pessoa.nome === "Caio")).toBe(true);
    expect(dashboard.pessoas.some((pessoa) => pessoa.nome === "Inativa")).toBe(false);
    expect(dashboard.totalDoStaff).toBe(6);
    expect(Object.keys(dashboard.semServir[0]!).sort()).toEqual(["eventosSemServir", "funcoes", "nome", "pessoaId", "poloNome", "ultimoServico"]);

    // 2024 está fora de "este ano" e dos últimos 12 meses. A sequência não muda.
    expect(resumo(await carregarDashboardDoStaff({ periodo: "este-ano" }, agora))).toEqual(resumo(dashboard));
    expect(resumo(await carregarDashboardDoStaff({ polo: "POA" }, agora))).toEqual([
      ["Bia", 2, null, "Porto Alegre"],
      ["Otto", 2, null, "Porto Alegre"],
    ]);
    expect(resumo(await carregarDashboardDoStaff({ funcao: "DJ" }, agora))).toEqual([["Lia", 3, null, "Americana"]]);
    // A busca filtra a tabela, não este bloco.
    expect(resumo(await carregarDashboardDoStaff({ busca: "Lia" }, agora))).toEqual(resumo(dashboard));
  });

  it("a leitura roda com o papel de leitura da produção (app_eventos_leitura)", async () => {
    const leitura = teste.banco!.dbComoPapel("app_eventos_leitura");
    teste.comoLeitura = leitura.db;
    try {
      expect((await carregarDashboardDoStaff({}, agora)).semServir).toHaveLength(3);
    } finally {
      teste.comoLeitura = null;
      await leitura.encerrar();
    }
  });
});
