import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type * as Base from "@/fluxos/_base";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { carregarDashboardDoStaff } from "..";

const teste = vi.hoisted(() => ({ banco: null as BancoDeTeste | null }));
vi.mock("@/fluxos/_base", async (importOriginal) => {
  const real = await importOriginal<typeof Base>();
  return { ...real, bancoParaLeitura: async () => teste.banco!.db };
});

describe.skipIf(!TEST_DATABASE_URL)("serviu no período só conta quem aceitou", () => {
  // 30/11/2026, meio-dia em São Paulo. Banco do TEST_DATABASE_URL (nesta VM, o local da porta 55432).
  const agora = new Date("2026-11-30T15:00:00Z");
  const pessoas: Record<string, string> = {};

  const um = async (texto: string, params: unknown[] = []) => ((await teste.banco!.sql(texto, params)) as Record<string, string>[])[0]!;

  async function staff(nome: string, polo: string): Promise<void> {
    const { id } = await um(`insert into core.pessoa (nome_completo, ativo) values ($1, true) returning id`, [nome]);
    await teste.banco!.sql(`insert into eventos.pessoa_evento (pessoa_id, polo_id) values ($1, $2)`, [id, polo]);
    await teste.banco!.sql(`insert into eventos.pessoa_funcao (pessoa_id, funcao_id) select $1, id from eventos.funcao where codigo = 'STAFF'`, [id]);
    pessoas[nome] = id!;
  }

  async function evento(codigo: string, inicio: string, polo: string): Promise<string> {
    return (
      await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, polo_id, tipo_evento_id)
         select $1, $1, $2::timestamptz, $2::timestamptz + interval '2 days', 'PLANEJADO', $3, (select id from eventos.tipo_evento where sigla = 'ASM')
         returning id`,
        [codigo, inicio, polo],
      )
    ).id!;
  }

  async function convocar(eventoId: string, nome: string, status: string): Promise<void> {
    const escalaId = (
      await um(
        `insert into eventos.escala (evento_id, funcao_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
         select $1, (select id from eventos.funcao where codigo = 'STAFF'), (e.inicio at time zone 'America/Sao_Paulo')::date, '08:00', '18:00', 1, 'ABERTA'
         from eventos.evento e where e.id = $1
         returning id`,
        [eventoId],
      )
    ).id!;
    await teste.banco!.sql(`insert into eventos.convocacao (escala_id, pessoa_id, status, principal) values ($1, $2, $3, true)`, [escalaId, pessoas[nome], status]);
  }

  beforeAll(async () => {
    teste.banco = await criarBancoDeTeste();
    const americana = (await um(`insert into core.polo (codigo, nome) values ('AM', 'Americana') returning id`)).id!;
    await staff("Nia", americana);
    await staff("Rui", americana);
    const junho = await evento("AM_JUN", "2026-06-01T15:00:00Z", americana);
    const setembro = await evento("AM_SET", "2026-09-01T15:00:00Z", americana);
    const outubro = await evento("AM_OUT", "2026-10-01T15:00:00Z", americana);
    const futuro = await evento("AM_FUT", "2026-12-15T15:00:00Z", americana);
    await convocar(junho, "Nia", "CONVIDADA");
    await convocar(setembro, "Nia", "SUGERIDA");
    await convocar(outubro, "Rui", "ACEITA");
    await convocar(futuro, "Rui", "ACEITA");
  }, 60_000);

  afterAll(async () => {
    await teste.banco?.encerrar();
  });

  it("sugerida e convidada não entram em serviu nem no último evento; aceita entra", async () => {
    const dashboard = await carregarDashboardDoStaff({}, agora);
    const linha = (nome: string) => dashboard.pessoas.find((pessoa) => pessoa.nome === nome)!;

    const nia = linha("Nia");
    expect(nia.serviu).toBe(0);
    expect(nia.ultimoEvento).toBeNull();
    expect(nia.convocacoes).toBe(2);

    const rui = linha("Rui");
    expect(rui.serviu).toBe(1);
    expect(rui.ultimoEvento?.codigo).toBe("AM_OUT");
    expect(dashboard.numeros.serviram).toBe(1);
  });
});
