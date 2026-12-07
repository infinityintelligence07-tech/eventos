import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import * as escalas from "../../escalas";
import { resumoParaInicio as daLogistica, salvarVooPrevisto } from "../../logistica";
import { informarAndamento } from "../../sdc";
import { carregarDashboardAgencia, carregarDashboardGeral, carregarDashboardOperacional, carregarDashboardTatico } from "..";

const estado = vi.hoisted(() => ({ banco: null as BancoDeTeste | null }));

// Os fluxos abrem a transação por @/fluxos/_base; aqui ela vai para o banco descartável do teste.
vi.mock("@/fluxos/_base", async (original) => {
  const base = await original<typeof import("@/fluxos/_base")>();
  return {
    ...base,
    transacao: async (_ator: unknown, trabalho: (tx: never) => Promise<unknown>) => (await import("@/fluxos/_base/banco")).transacaoNoBanco(estado.banco!.db, trabalho as never),
    bancoParaLeitura: async () => estado.banco!.db,
  };
});

// Evento de 10/04 a 12/04/2027. Com voo: libera em 31/12, envia até 05/01 e aprova até 10/01. Sem voo: libera em 01/03,
// envia até 04/03 e aprova até 06/03.
describe.skipIf(!TEST_DATABASE_URL)("Painel de controle e Dashboard por prazo das trilhas", () => {
  let banco: BancoDeTeste;
  let quemMonta: string;
  let lider: string;
  let sdc: { acessoSdcId: string; origem: "LOCAL" };
  let eventoId: string;
  let escalaId: string;
  const pessoas: Record<string, string> = {};

  const em = (data: string, usuarioId = quemMonta) => ({ ator: { usuarioId, pessoaId: null, origem: "LOCAL" as const }, agora: new Date(`${data}T15:00:00Z`) });
  const no = (data: string) => new Date(`${data}T15:00:00Z`);
  // O histórico (registro_acao) é gravado com o relógio do banco, que o teste não controla: as contas "do mês" são
  // feitas no mês de verdade, e o prazo de cada etapa continua vindo do instante simulado da ação.
  const hojeDeVerdade = new Date();
  const diaDeVerdade = hojeDeVerdade.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const mesDeVerdade = diaDeVerdade.slice(0, 7);
  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const prever = (nome: string, data: string) =>
    salvarVooPrevisto({ eventoId, pessoaId: pessoas[nome]!, origemCidade: "Manaus (AM)", destinoCidade: "Porto Alegre (RS)", dataIda: "2027-04-09", dataVolta: "2027-04-12" }, em(data).ator, em(data).agora);

  async function escalar(nome: string, opcoes: { deAviao?: boolean; hotel?: boolean } = {}): Promise<void> {
    const id = (await um(`insert into core.pessoa (nome_completo) values ($1) returning id`, [nome])).id as string;
    await banco.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [id]);
    pessoas[nome] = id;
    const { convocacaoId } = await escalas.porNaVaga({ eventoId, escalaId, pessoaId: id, deAviao: opcoes.deAviao }, em("2026-12-20"));
    if (!opcoes.deAviao) await escalas.atualizarConvocacao({ eventoId, convocacaoId, mudanca: { campo: "deslocamento", deslocamento: "CARONA" } }, em("2026-12-20"));
    if (opcoes.hotel) await escalas.atualizarConvocacao({ eventoId, convocacaoId, mudanca: { campo: "hotel", precisaHotel: true } }, em("2026-12-20"));
  }

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    estado.banco = banco;
    quemMonta = (await um(`insert into core.usuario (email, nome_usuario) values ('time@exemplo.test', 'Quem monta') returning id`)).id as string;
    lider = (await um(`insert into core.usuario (email, nome_usuario) values ('lider@exemplo.test', 'Líder') returning id`)).id as string;
    sdc = { acessoSdcId: (await um(`insert into eventos.acesso_sdc (email, nome, criado_por) values ('agencia@exemplo.test', 'Agência (teste)', $1) returning id`, [quemMonta])).id as string, origem: "LOCAL" };
    const tipo = (await um(`select id from eventos.tipo_evento where sigla = 'IPR' and regra_vagas = '{}'::jsonb`)).id as string;
    eventoId = (await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id) values ('Imersao prazos', 'IMERSAO_PRAZOS', '2027-04-10T12:00:00Z', '2027-04-12T21:00:00Z', 'PLANEJADO', $1) returning id`,
      [tipo],
    )).id as string;
    // Uma Masterclass e um evento cancelado no mesmo período: nenhum dos dois entra no quadro.
    await banco.sql(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id)
       select 'Masterclass', 'MC_FORA', '2027-04-10T12:00:00Z', '2027-04-10T21:00:00Z', 'PLANEJADO', id from eventos.tipo_evento where sigla = 'MC'`,
    );
    await banco.sql(`insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id) values ('Cancelado', 'CANCELADO_FORA', '2027-04-10T12:00:00Z', '2027-04-12T21:00:00Z', 'CANCELADO', $1)`, [tipo]);
    const staff = (await escalas.carregarMontagem(eventoId))!.funcoes.find((funcao) => funcao.codigo === "STAFF")!.id;
    escalaId = (await escalas.adicionarVagaManual({ eventoId, funcaoId: staff, quantidade: 6 }, em("2026-12-01"))).escalaId;
    await escalar("Vera Voa", { deAviao: true, hotel: true });
    await escalar("Tito Voa", { deAviao: true });
    await escalar("Caio Carona");
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("antes de enviar: a escala de avião está com quem monta, no prazo, e a sem voo ainda não liberou", async () => {
    const operacional = await carregarDashboardOperacional({}, no("2027-01-02"));
    expect(operacional.numeros).toEqual({ paraCriar: 0, emPreenchimento: 1, naoAprovadas: 0, aguardandoLiberacao: 1, noPrazo: 1, emAtencao: 0, atrasadas: 0, aEnviar: 1, proximaLiberacao: "2027-03-01" });
    expect(operacional.trilhas).toHaveLength(1);
    expect(operacional.trilhas[0]).toMatchObject({
      tipo: "COM_VOO",
      estado: "EM_PREENCHIMENTO",
      pessoas: 2,
      voosFaltando: 2,
      evento: { codigo: "IMERSAO_PRAZOS", cidade: null, vagas: 6, preenchidas: 3 },
      pendencia: { etapa: "ENVIO", prazo: "2027-01-05", dias: 3, situacao: "NO_PRAZO" },
    });
    // O número clicado troca a lista; o filtro de trilha tira a outra da conta.
    expect((await carregarDashboardOperacional({ ver: "liberacao" }, no("2027-01-02"))).trilhas.map((trilha) => trilha.tipo)).toEqual(["SEM_VOO"]);
    expect((await carregarDashboardOperacional({ trilha: "sem" }, no("2027-01-02"))).numeros).toMatchObject({ emPreenchimento: 0, aguardandoLiberacao: 1, aEnviar: 0 });
    expect((await carregarDashboardOperacional({ tipo: "ASM" }, no("2027-01-02"))).numeros).toMatchObject({ aEnviar: 0, aguardandoLiberacao: 0 });

    // No Painel de controle a mesma trilha é uma linha, que vence no prazo de envio dela.
    const itens = await escalas.resumoParaInicio(no("2027-01-02"));
    expect(itens[0]).toMatchObject({ chave: "trilhas-a-enviar", quantidade: 1 });
    expect(itens[0]!.fila![0]).toMatchObject({
      titulo: "IMERSAO_PRAZOS · escala de avião · enviar",
      detalhe: "2 pessoas de avião · falta o voo de 2 · até 05/01",
      vence: "2027-01-05",
      etiqueta: "Em 3 dias",
      tom: "neutro",
      acao: "Continuar escala",
      trilha: { tipo: "COM_VOO", etapa: "enviar" },
    });
    expect(itens[3]!.agenda).toEqual([{ dia: "2027-03-01", rotulo: "IMERSAO_PRAZOS", detalhe: "Escala · em 58 dias", href: `/eventos/${eventoId}/escala` }]);
  });

  it("enviada com atraso: sai do operacional e entra no tático, com o prazo da líder", async () => {
    await prever("Vera Voa", "2027-01-06");
    await prever("Tito Voa", "2027-01-06");
    // No dia 06 o prazo de envio (05/01) já passou.
    expect((await escalas.resumoParaInicio(no("2027-01-06")))[0]!.fila![0]).toMatchObject({ detalhe: "2 pessoas de avião · voos preenchidos · era até 05/01", etiqueta: "Atrasada há 1 dia", urgencia: "critica", tom: "perigo" });
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-07"));

    expect((await carregarDashboardOperacional({}, no("2027-01-09"))).numeros).toMatchObject({ aEnviar: 0, emPreenchimento: 0 });
    const tatico = await carregarDashboardTatico({}, no("2027-01-09"));
    expect(tatico.numeros).toEqual({ aguardando: 1, vencendo: 1, atrasadas: 0, emRisco: 0, maisAntiga: "2027-01-07" });
    expect(tatico.aguardando[0]).toMatchObject({ tipo: "COM_VOO", enviadaEm: "2027-01-07", enviadaPor: "Quem monta", pendencia: { etapa: "APROVACAO", prazo: "2027-01-10", dias: 1, situacao: "ATENCAO" } });
    expect((await escalas.resumoParaInicio(no("2027-01-09")))[1]!.fila![0]).toMatchObject({
      titulo: "IMERSAO_PRAZOS · escala de avião · aprovar",
      detalhe: "Com a líder desde 07/01 · 2 pessoas de avião · até 10/01",
      etiqueta: "Vence amanhã",
      tom: "atencao",
      href: "/escalas/aprovacao",
    });
  });

  it("não aprovada: volta para o operacional com o motivo e fica em risco no tático", async () => {
    await escalas.devolverTrilha({ eventoId, tipo: "COM_VOO", motivo: "Faltam dois líderes." }, em("2027-01-09", lider));

    const operacional = await carregarDashboardOperacional({ ver: "nao-aprovadas" }, no("2027-01-09"));
    expect(operacional.numeros).toMatchObject({ naoAprovadas: 1, atrasadas: 1, aEnviar: 1 });
    expect(operacional.trilhas[0]).toMatchObject({ estado: "DEVOLVIDA", devolucao: { em: diaDeVerdade, motivo: "Faltam dois líderes." }, pendencia: { dias: -4, situacao: "ATRASADO" } });
    expect((await escalas.resumoParaInicio(no("2027-01-09")))[0]!.fila![0]).toMatchObject({ titulo: "IMERSAO_PRAZOS · escala de avião · corrigir e reenviar", detalhe: "Não aprovada: “Faltam dois líderes.”", acao: "Rever escala" });

    const tatico = await carregarDashboardTatico({}, no("2027-01-09"));
    expect(tatico.numeros).toMatchObject({ aguardando: 0, emRisco: 1 });
    expect(tatico.emRisco[0]).toMatchObject({ tipo: "COM_VOO", prazoDaLider: { prazo: "2027-01-10", dias: 1, situacao: "ATENCAO" } });
  });

  it("no mês: cada trilha conta uma vez, pela data em que a etapa foi feita, com o prazo que valia", async () => {
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "DEVOLVIDA" }, em("2027-01-11"));
    await escalas.aprovarTrilha({ eventoId, tipo: "COM_VOO" }, em("2027-01-12", lider));

    const operacional = await carregarDashboardOperacional({ ver: "enviadas" }, hojeDeVerdade);
    expect(operacional.mes.periodo.referencia).toBe(mesDeVerdade);
    expect(operacional.mes.cumprimento).toEqual({
      // O primeiro envio (07/01) foi dois dias depois do prazo; o reenvio de 11/01 não conta de novo.
      envios: { total: 1, noPrazo: 0, comAtraso: 1 },
      aprovacoes: { total: 1, noPrazo: 0, comAtraso: 1 },
      naoAprovadas: { total: 1, reenviadas: 1, comOTime: 0 },
    });
    expect(operacional.etapas).toEqual([expect.objectContaining({ acao: "ENVIADA_APROVACAO", dia: diaDeVerdade, prazo: "2027-01-05", noPrazo: false, diasDeAtraso: 2, por: "Quem monta", statusAtual: "APROVADA" })]);
    expect(operacional.etapas[0]!.evento).toMatchObject({ id: eventoId, codigo: "IMERSAO_PRAZOS", dataInicio: "2027-04-10", dataFim: "2027-04-12" });
    expect(operacional.trilhas).toEqual([]);
    // O mês anterior não teve etapa nenhuma: "sem dados", nunca 0%.
    expect(operacional.mes.anterior.cumprimento).toEqual({ envios: { total: 0, noPrazo: 0, comAtraso: 0 }, aprovacoes: { total: 0, noPrazo: 0, comAtraso: 0 }, naoAprovadas: { total: 0, reenviadas: 0, comOTime: 0 } });
    // O filtro de trilha vale também para o histórico.
    expect((await carregarDashboardOperacional({ trilha: "sem" }, hojeDeVerdade)).mes.cumprimento.envios.total).toBe(0);
    expect((await carregarDashboardOperacional({ tipo: "ASM" }, hojeDeVerdade)).mes.cumprimento.envios.total).toBe(0);

    const tatico = await carregarDashboardTatico({ ver: "nao-aprovadas" }, hojeDeVerdade);
    expect(tatico.etapas).toEqual([expect.objectContaining({ acao: "DEVOLVIDA", dia: diaDeVerdade, motivo: "Faltam dois líderes.", por: "Líder", statusAtual: "APROVADA" })]);
    expect((await carregarDashboardTatico({ ver: "aprovadas" }, hojeDeVerdade)).etapas).toEqual([expect.objectContaining({ acao: "APROVADA", prazo: "2027-01-10", noPrazo: false, diasDeAtraso: 2, motivo: null })]);
  });

  it("agência: os voos da trilha aprovada viram pedidos pendentes, com o tempo em aberto e o impedimento", async () => {
    const pedidos = (await banco.sql(`select referencia, pessoa_id from eventos.pedido_sdc where evento_id = $1 order by referencia`, [eventoId])) as { referencia: string; pessoa_id: string }[];
    expect(pedidos).toHaveLength(2);
    await informarAndamento({ referencia: pedidos[0]!.referencia, andamento: "IMPEDIDO", motivo: "Sem voo direto no dia 09/04." }, sdc, no("2027-01-14"));

    const agencia = await carregarDashboardAgencia({}, no("2027-01-20"));
    expect(agencia.indicadores).toEqual({
      voos: { pendentes: 2, emitidos: 0 },
      hospedagens: { pendentes: 0, reservadas: 0 },
      emAndamento: 0,
      comImpedimento: 1,
      pessoas: 2,
      pedidosPendentes: 2,
      // Pedidos em 12/01, vistos em 20/01.
      tempo: { mediaDias: 8, maiorDias: 8 },
    });
    expect(agencia.pedidos.map((pedido) => [pedido.referencia, pedido.trajeto, pedido.rota, pedido.diasEmAberto, pedido.evento.codigo])).toEqual(
      pedidos.map((pedido) => [pedido.referencia, "IDA_E_VOLTA", "Manaus (AM) → Porto Alegre (RS)", 8, "IMERSAO_PRAZOS"]),
    );
    const comImpedimento = await carregarDashboardAgencia({ ver: "impedimento" }, no("2027-01-20"));
    expect(comImpedimento.pedidos).toEqual([expect.objectContaining({ referencia: pedidos[0]!.referencia, andamento: "IMPEDIDO", andamentoMotivo: "Sem voo direto no dia 09/04." })]);
    expect((await carregarDashboardAgencia({ ver: "hospedagens" }, no("2027-01-20"))).pedidos).toEqual([]);
    expect((await carregarDashboardAgencia({ tipo: "ASM" }, no("2027-01-20"))).indicadores.pedidosPendentes).toBe(0);

    // O número "Com a agência" do Painel de controle sai da mesma conta.
    expect((await daLogistica(no("2027-01-20"))).find((item) => item.chave === "pedidos-com-a-agencia")).toMatchObject({ quantidade: 2, semCartao: true });
  });

  it("geral: eventos distintos em cada indicador, e o cumprimento dos prazos no período da aba", async () => {
    const { gestao } = await carregarDashboardGeral({ ref: mesDeVerdade, ver: "logistica-pendente" }, no("2027-01-20"));
    // A com voo já foi aprovada e a sem voo ainda não liberou: a escala não está pendente; os voos esperam a agência.
    expect(gestao.eventos).toBe(1);
    expect(gestao.numeros).toEqual({ "escala-pendente": 0, "escala-atrasada": 0, "logistica-pendente": 1, concluidos: 0 });
    expect(gestao.cumprimento.envios).toEqual({ total: 1, noPrazo: 0, comAtraso: 1 });
    expect(gestao.lista).toEqual([
      expect.objectContaining({
        codigo: "IMERSAO_PRAZOS",
        trilhas: [
          { tipo: "COM_VOO", estado: "APROVADA", pendencia: null },
          { tipo: "SEM_VOO", estado: "AGUARDANDO_LIBERACAO", pendencia: null },
        ],
        voos: { deAviao: 2, emitidos: 0 },
        hotel: { precisam: 1, comReserva: 0 },
        pedidosAbertos: 2,
        concluido: false,
      }),
    ]);
    // Em março a sem voo liberou e passou do prazo de envio: o evento volta a ter escala pendente e atrasada.
    const emMarco = (await carregarDashboardGeral({ ref: "2020-03" }, no("2027-03-08"))).gestao;
    expect(emMarco.numeros).toMatchObject({ "escala-pendente": 1, "escala-atrasada": 1 });
    expect(emMarco.cumprimento.envios.total).toBe(0);
    expect(emMarco.lista).toEqual([]);
  });

  it("agência: o período corta pelo dia em que o evento começa, em São Paulo, inclusive nas bordas", async () => {
    const tipo = (await um(`select id from eventos.tipo_evento where sigla = 'IPR' and regra_vagas = '{}'::jsonb`)).id as string;
    const pessoa = pessoas["Vera Voa"]!;
    // 03:00Z é meia-noite em America/Sao_Paulo (UTC−3). 02:30Z ainda é o dia anterior.
    const casos = [
      ["FORA_ANTES", "2027-06-10T02:30:00Z"],
      ["BORDA_INICIO", "2027-06-10T03:00:00Z"],
      ["DENTRO", "2027-06-11T15:00:00Z"],
      ["BORDA_FIM", "2027-06-13T02:30:00Z"],
      ["FORA_DEPOIS", "2027-06-13T03:00:00Z"],
    ] as const;
    for (const [codigo, inicio] of casos) {
      const id = (await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id)
         values ($1, $2, $3, $3::timestamptz + interval '2 hours', 'PLANEJADO', $4) returning id`,
        [codigo, codigo, inicio, tipo],
      )).id as string;
      await banco.sql(`insert into eventos.pedido_sdc (tipo, evento_id, pessoa_id) values ('VOO', $1, $2)`, [id, pessoa]);
    }

    const agencia = await carregarDashboardAgencia(
      {
        intervalo: {
          inicio: "2027-06-10",
          fim: "2027-06-12",
          de: "2027-06-10",
          ate: "2027-06-13",
          fuso: "America/Sao_Paulo",
          rotulo: "10/06/2027 a 12/06/2027",
        },
      },
      no("2027-01-20"),
    );
    expect(agencia.pedidos.map((pedido) => pedido.evento.codigo).sort()).toEqual(["BORDA_FIM", "BORDA_INICIO", "DENTRO"]);
    expect(agencia.indicadores.pedidosPendentes).toBe(3);
  });
});
