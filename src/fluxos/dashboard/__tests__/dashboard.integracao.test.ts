import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type * as Base from "@/fluxos/_base";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { carregarDashboardDoStaff, carregarDashboardGeral } from "..";

const teste = vi.hoisted(() => ({ banco: null as BancoDeTeste | null, comoLeitura: null as Base.Db | null }));
vi.mock("@/fluxos/_base", async (importOriginal) => {
  const real = await importOriginal<typeof Base>();
  return { ...real, bancoParaLeitura: async () => teste.comoLeitura ?? teste.banco!.db };
});

describe.skipIf(!TEST_DATABASE_URL)("fluxos da Dashboard no banco", () => {
  // 30/11/2026, meio-dia em São Paulo.
  const agora = new Date("2026-11-30T15:00:00Z");
  const pessoas: Record<string, string> = {};

  const um = async (texto: string, params: unknown[] = []) => ((await teste.banco!.sql(texto, params)) as Record<string, string>[])[0]!;

  async function staff(nome: string, { polo, ativo = true, cadastro = "2025-01-01T12:00:00Z" }: { polo?: string; ativo?: boolean; cadastro?: string } = {}): Promise<string> {
    const { id } = await um(`insert into core.pessoa (nome_completo, ativo) values ($1, $2) returning id`, [nome, ativo]);
    await teste.banco!.sql(`insert into eventos.pessoa_evento (pessoa_id, polo_id, criado_em) values ($1, $2, $3::timestamptz)`, [id, polo ?? null, cadastro]);
    await teste.banco!.sql(`insert into eventos.pessoa_funcao (pessoa_id, funcao_id) select $1, id from eventos.funcao where codigo = 'STAFF'`, [id]);
    pessoas[nome] = id!;
    return id!;
  }

  async function evento(codigo: string, inicio: string, { polo, statusEscala = "SEM_ESCALA", status = "PLANEJADO", tipo = "ASM" }: { polo?: string; statusEscala?: string; status?: string; tipo?: string } = {}): Promise<string> {
    const aprovada = statusEscala === "APROVADA" || statusEscala === "COMUNICADA";
    return (
      await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, polo_id, status_escala, aprovado_em, tipo_evento_id)
         select $1, $1, $2::timestamptz, $2::timestamptz + interval '2 days', $3, $4, $5, case when $6 then now() end, (select id from eventos.tipo_evento where sigla = $7)
         returning id`,
        [codigo, inicio, status, polo ?? null, statusEscala, aprovada, tipo],
      )
    ).id!;
  }

  async function escala(eventoId: string, vagas: number, funcao = "STAFF"): Promise<string> {
    return (
      await um(
        `insert into eventos.escala (evento_id, funcao_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
         select $1, (select id from eventos.funcao where codigo = $3), (e.inicio at time zone 'America/Sao_Paulo')::date, '08:00', '18:00', $2, 'ABERTA' from eventos.evento e where e.id = $1
         returning id`,
        [eventoId, vagas, funcao],
      )
    ).id!;
  }

  const convocar = (escalaId: string, nome: string, status = "ACEITA", principal = true) =>
    teste.banco!.sql(`insert into eventos.convocacao (escala_id, pessoa_id, status, principal) values ($1, $2, $3, $4)`, [escalaId, pessoas[nome], status, principal]);

  async function custo(eventoId: string, nome: string, centavos: number, statusAuditoria: string, numero: number) {
    await teste.banco!.sql(
      `insert into eventos.solicitacao_custo (protocolo, evento_id, pessoa_id, status_auditoria, status_financeiro, total_centavos)
       values ($1, $2, $3, $4, $5, $6)`,
      [`STF-202611-${String(numero).padStart(4, "0")}`, eventoId, pessoas[nome], statusAuditoria, statusAuditoria === "APROVADO" ? "AGUARDANDO_PAGAMENTO" : "AGUARDANDO_AUDITORIA", centavos],
    );
  }

  async function pedidoDaAgencia(eventoId: string, tipo: "VOO" | "HOSPEDAGEM", situacao: string, centavos: number | null, solicitadoEm: string, nome?: string) {
    await teste.banco!.sql(
      `insert into eventos.pedido_sdc (tipo, evento_id, pessoa_id, situacao, valor_centavos, data_solicitacao, emitido_em, cancelado_em)
       values ($1, $2, $3, $4, $5, $6::date, case when $4 = 'EMITIDO' then now() end, case when $4 = 'CANCELADO' then now() end)`,
      [tipo, eventoId, tipo === "VOO" ? pessoas[nome ?? "Ana"] : null, situacao, centavos, solicitadoEm],
    );
  }

  beforeAll(async () => {
    teste.banco = await criarBancoDeTeste();
    const americana = (await um(`insert into core.polo (codigo, nome) values ('AM', 'Americana') returning id`)).id!;
    const portoAlegre = (await um(`insert into core.polo (codigo, nome) values ('POA', 'Porto Alegre') returning id`)).id!;

    await staff("Ana", { polo: americana });
    await staff("Bruno", { polo: americana });
    await staff("Carla", { polo: portoAlegre });
    // Sem polo no cadastro: vale o do vínculo ativo no GH.
    await staff("Davi");
    await teste.banco.sql(`insert into core.vinculo (pessoa_id, tipo, polo_id, data_inicio, status) values ($1, 'STAFF', $2, '2025-01-01', 'ATIVO')`, [pessoas.Davi, portoAlegre]);
    // Cadastrada depois que a primeira enquete fechou: essa enquete não conta para ela.
    await staff("Érica", { cadastro: "2026-11-10T12:00:00Z" });
    await staff("Inativa", { polo: americana, ativo: false });

    // Novembro: um evento aprovado e já acontecido, um em montagem ainda por vir (30/11 à noite), um cancelado.
    const asm = await evento("ASM_AM_1", "2026-11-06T12:00:00Z", { polo: americana, statusEscala: "APROVADA" });
    const noite = await evento("ASM_POA_2", "2026-11-30T23:00:00Z", { polo: portoAlegre, statusEscala: "RASCUNHO" });
    const cancelado = await evento("ASM_AM_X", "2026-11-15T12:00:00Z", { polo: americana, status: "CANCELADO", statusEscala: "APROVADA" });
    // Outubro (mês anterior) e um evento de 2025 (fora dos 12 meses do staff: 30/11/2025 em diante).
    const outubro = await evento("CONF_AM_3", "2026-10-10T12:00:00Z", { polo: americana, statusEscala: "COMUNICADA", tipo: "CONF" });
    const antigo = await evento("ASM_AM_0", "2025-06-01T12:00:00Z", { polo: americana, statusEscala: "COMUNICADA" });
    // 01/12 às 01:00 UTC ainda é 30/11 em São Paulo: entra em novembro.
    const virada = await evento("ASM_AM_4", "2026-12-01T01:00:00Z", { polo: americana });

    const staffDoAsm = await escala(asm, 3);
    const liderDoAsm = await escala(asm, 1, "STAFF_LIDER");
    await convocar(staffDoAsm, "Ana");
    await convocar(liderDoAsm, "Ana", "ACEITA", false); // segunda função: uma pessoa, duas vagas
    await convocar(staffDoAsm, "Bruno", "CANCELADA");
    await convocar(staffDoAsm, "Carla", "RECUSADA");
    await convocar(liderDoAsm, "Carla", "ACEITA"); // saiu de uma função e ficou em outra: não desmarcou
    await teste.banco.sql(`insert into eventos.escala (evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status, deleted_at) values ($1, '2026-11-06', '08:00', '18:00', 50, 'ABERTA', now())`, [asm]);

    const staffDaNoite = await escala(noite, 2);
    await convocar(staffDaNoite, "Ana");
    await convocar(staffDaNoite, "Davi");
    await convocar(await escala(cancelado, 9), "Bruno");
    const staffDeOutubro = await escala(outubro, 2);
    await convocar(staffDeOutubro, "Ana");
    await convocar(staffDeOutubro, "Bruno");
    await convocar(await escala(antigo, 1), "Bruno");
    await escala(virada, 4);

    await custo(asm, "Ana", 30_000, "APROVADO", 1);
    await custo(asm, "Carla", 99_999, "PENDENTE", 2);
    await custo(outubro, "Ana", 5_000, "APROVADO", 3);
    await custo(cancelado, "Bruno", 77_777, "APROVADO", 4);
    await pedidoDaAgencia(asm, "VOO", "EMITIDO", 120_000, "2026-08-08"); // 90 dias antes
    await pedidoDaAgencia(asm, "VOO", "PEDIDO", null, "2026-10-27", "Carla"); // 10 dias antes
    await pedidoDaAgencia(asm, "VOO", "CANCELADO", 50_000, "2026-09-01", "Bruno");
    await pedidoDaAgencia(asm, "HOSPEDAGEM", "EMITIDO", 200_000, "2026-09-01");
    await pedidoDaAgencia(outubro, "VOO", "EMITIDO", 10_000, "2026-09-01");

    // Duas enquetes em 2026 e uma de 2025 (fora dos 12 meses).
    const enquete = async (titulo: string, criadoEm: string, fechaEm: string, eventoId: string) => {
      const { id } = await um(`insert into eventos.enquete (titulo, fecha_em, criado_em) values ($1, $2::timestamptz, $3::timestamptz) returning id`, [titulo, fechaEm, criadoEm]);
      await teste.banco!.sql(`insert into eventos.enquete_evento (enquete_id, evento_id) values ($1, $2)`, [id, eventoId]);
      return id!;
    };
    const responder = (enqueteId: string, eventoId: string, nome: string) =>
      teste.banco!.sql(`insert into eventos.disponibilidade (enquete_id, evento_id, pessoa_id, disponivel) values ($1, $2, $3, true)`, [enqueteId, eventoId, pessoas[nome]]);
    const primeira = await enquete("Outubro", "2026-09-01T12:00:00Z", "2026-09-10T12:00:00Z", outubro);
    const segunda = await enquete("Novembro", "2026-10-20T12:00:00Z", "2026-11-20T12:00:00Z", asm);
    const velha = await enquete("2025", "2025-05-01T12:00:00Z", "2025-05-10T12:00:00Z", antigo);
    await responder(primeira, outubro, "Ana");
    await responder(segunda, asm, "Ana");
    await responder(segunda, asm, "Bruno");
    await responder(velha, antigo, "Carla");
  }, 60_000);

  afterAll(async () => {
    await teste.banco?.encerrar();
  });

  it("Geral: o mês conta pelo dia de São Paulo, sem cancelado, com escalas, voos, custos e comparação", async () => {
    const { indicadores, opcoes, filtros } = await carregarDashboardGeral({ ref: "2026-11" }, agora);

    expect(filtros).toEqual({ polo: null, tipo: null });
    expect(opcoes.polos.map((polo) => polo.codigo)).toEqual(["AM", "POA"]);
    expect(indicadores.eventos).toBe(3);
    // Vagas: 3 + 1 (ASM), 2 (noite) e 4 (virada); a escala apagada (50) e a do cancelado (9) não entram.
    expect(indicadores.escalas).toEqual({ feitas: 1, aguardando: 0, emMontagem: 1, semEscala: 1, vagas: 10, preenchidas: 5 });
    expect(indicadores.voos).toMatchObject({ pedidos: 3, comprados: 1, aguardando: 1, cancelados: 1, antecedenciaMediaDias: 50, depoisDoPrazo: 1, prazoDias: 60, valorMedioCentavos: 120_000, gastoCentavos: 120_000 });
    expect(indicadores.custos).toEqual({ staffCentavos: 30_000, voosCentavos: 120_000, hospedagemCentavos: 200_000, totalCentavos: 350_000, porEventoCentavos: 116_667 });
    // Ana (duas funções no ASM e na noite), Carla e Davi: três pessoas, quatro participações.
    expect(indicadores.pessoas).toBe(3);
    expect(indicadores.participacoes).toBe(4);
    expect(indicadores.comparacoes).toEqual({
      escalasFeitas: { atual: 1, anterior: 1, rotuloDoAnterior: "out" },
      voosPedidos: { atual: 3, anterior: 1, rotuloDoAnterior: "out" },
      custoCentavos: { atual: 350_000, anterior: 15_000, rotuloDoAnterior: "out" },
      pessoas: { atual: 3, anterior: 2, rotuloDoAnterior: "out" },
    });
    expect(indicadores.custosDoAno.meses.filter((mes) => mes.totalCentavos > 0).map((mes) => [mes.mes, mes.totalCentavos])).toEqual([
      [10, 15_000],
      [11, 350_000],
    ]);
    expect(indicadores.custoPorEvento.map((linha) => [linha.codigo, linha.pessoas, linha.totalCentavos])).toEqual([
      ["ASM_AM_1", 2, 350_000],
      // Empate no custo: o que começa antes vem primeiro e, no mesmo dia, a ordem do código.
      ["ASM_AM_4", 0, 0],
      ["ASM_POA_2", 2, 0],
    ]);
    expect(indicadores.porPolo.map((polo) => [polo.nome, polo.eventos, polo.escalasFeitas, polo.custoCentavos])).toEqual([
      ["Americana", 2, 1, 350_000],
      ["Porto Alegre", 1, 0, 0],
    ]);
  });

  it("Geral: polo e tipo filtram tudo, inclusive o gráfico do ano; filtro que não existe é ignorado", async () => {
    const doPolo = (await carregarDashboardGeral({ ref: "2026-11", polo: "POA", tipo: "nada" }, agora)).indicadores;
    expect(doPolo.eventos).toBe(1);
    expect(doPolo.pessoas).toBe(2);
    expect(doPolo.custosDoAno.totalCentavos).toBe(0);

    const doAno = (await carregarDashboardGeral({ periodo: "ano", ref: "2026", tipo: "CONF" }, agora)).indicadores;
    expect(doAno.periodo).toMatchObject({ tipo: "ano", rotulo: "2026" });
    expect(doAno.eventos).toBe(1);
    expect(doAno.custos.totalCentavos).toBe(15_000);
    expect(doAno.comparacoes.custoCentavos).toEqual({ atual: 15_000, anterior: 0, rotuloDoAnterior: "2025" });
  });

  it("Staff: serviu, desmarcou, enquetes e último evento nos últimos 12 meses", async () => {
    const dashboard = await carregarDashboardDoStaff({ agrupar: "nao" }, agora);
    const linha = (nome: string) => {
      const pessoa = dashboard.pessoas.find((item) => item.nome === nome)!;
      return [pessoa.serviu, pessoa.convocacoes, pessoa.desmarcou, pessoa.enquetesRecebidas, pessoa.enquetesRespondidas, pessoa.ultimoEvento?.codigo ?? null, pessoa.poloNome];
    };

    expect(dashboard.totalDoStaff).toBe(5); // a inativa não entra
    // Ninguém fecha dois eventos do próprio polo sem servir. A conta não usa o período da tela.
    expect(dashboard.semServir).toEqual([]);
    expect(dashboard.periodo).toMatchObject({ chave: "12-meses", de: "2025-11-30", ate: "2026-12-01" });
    // Ana: outubro e ASM já aconteceram; o evento de hoje à noite ainda não começou.
    expect(linha("Ana")).toEqual([2, 3, 0, 2, 2, "ASM_AM_1", "Americana"]);
    // Bruno: serviu em outubro, foi tirado do ASM depois de avisado; o evento cancelado e o de 2025 não contam.
    expect(linha("Bruno")).toEqual([1, 2, 1, 2, 1, "CONF_AM_3", "Americana"]);
    // Carla: recusou uma função do ASM mas ficou em outra, então não desmarcou; a resposta dela é de 2025.
    expect(linha("Carla")).toEqual([1, 1, 0, 2, 0, "ASM_AM_1", "Porto Alegre"]);
    // Davi: só está no evento que ainda não começou; o polo vem do vínculo do GH.
    expect(linha("Davi")).toEqual([0, 1, 0, 2, 0, null, "Porto Alegre"]);
    // Érica: cadastrada depois que a primeira enquete fechou.
    expect(linha("Érica")).toEqual([0, 0, 0, 1, 0, null, null]);

    expect(dashboard.numeros).toEqual({
      cadastrados: 5,
      serviram: 3,
      participacoes: 4,
      mediaPorPessoa: 1.3,
      desmarcacoes: 1,
      convocacoes: 7,
      taxaDeDesmarcacao: 14,
      taxaDeResposta: 33,
      nuncaResponderam: 3,
    });
    expect(dashboard.destaques.maisServem.map((pessoa) => pessoa.nome)).toEqual(["Ana", "Bruno", "Carla"]);
    expect(dashboard.destaques.maisDesmarcam.map((pessoa) => pessoa.nome)).toEqual(["Bruno"]);
    expect(dashboard.destaques.maisRespondem.map((pessoa) => pessoa.nome)).toEqual(["Ana", "Bruno"]);
    expect(dashboard.destaques.nuncaRespondem.map((pessoa) => pessoa.nome)).toEqual(["Carla", "Davi", "Érica"]);
    expect(dashboard.pessoas[0]!.funcoes).toEqual([{ codigo: "STAFF", nome: "Staff" }]);
  });

  it("as duas telas rodam com o papel de leitura da produção (app_eventos_leitura)", async () => {
    const leitura = teste.banco!.dbComoPapel("app_eventos_leitura");
    teste.comoLeitura = leitura.db;
    try {
      expect((await carregarDashboardGeral({ ref: "2026-11" }, agora)).indicadores.eventos).toBe(3);
      expect((await carregarDashboardDoStaff({}, agora)).totalDoStaff).toBe(5);
    } finally {
      teste.comoLeitura = null;
      await leitura.encerrar();
    }
  });

  it("Staff: 'desde o começo' traz o evento e a enquete de 2025; polo filtra pelo polo da pessoa", async () => {
    const tudo = await carregarDashboardDoStaff({ periodo: "tudo" }, agora);
    const bruno = tudo.pessoas.find((pessoa) => pessoa.nome === "Bruno")!;
    const carla = tudo.pessoas.find((pessoa) => pessoa.nome === "Carla")!;
    expect([bruno.serviu, bruno.enquetesRecebidas]).toEqual([2, 3]);
    expect([carla.enquetesRecebidas, carla.enquetesRespondidas]).toEqual([3, 1]);

    const doPolo = await carregarDashboardDoStaff({ polo: "POA" }, agora);
    expect(doPolo.pessoas.map((pessoa) => pessoa.nome)).toEqual(["Carla", "Davi"]);
    expect(doPolo.numeros.cadastrados).toBe(2);
  });
});
