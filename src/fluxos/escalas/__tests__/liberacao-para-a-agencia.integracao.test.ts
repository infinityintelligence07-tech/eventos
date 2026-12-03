import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { RegraDeNegocioError } from "@/fluxos/_base";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { carregarHospedagem, carregarVoosDeQuemVaiDeAviao, informarAndamentoDoPedido, removerVooPrevisto, resumoParaInicio, salvarVooPrevisto } from "../../logistica";
import { carregarVoosDaSdc, informarAndamento } from "../../sdc";
import * as escalas from "..";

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

// Evento de 10/04 a 12/04/2027. A líder aprova a trilha com voo e o voo previsto de cada pessoa vira pedido.
describe.skipIf(!TEST_DATABASE_URL)("liberação para a agência: voo previsto, andamento e evento concluído", () => {
  let banco: BancoDeTeste;
  let quemMonta: string;
  let lider: string;
  let sdc: { acessoSdcId: string; origem: "LOCAL" };
  let eventoId: string;
  let escalaId: string;
  const pessoas: Record<string, string> = {};

  const em = (data: string, usuarioId = quemMonta) => ({ ator: { usuarioId, pessoaId: null, origem: "LOCAL" as const }, agora: new Date(`${data}T15:00:00Z`) });
  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const voo = (nome: string, mudancas: { dataIda?: string; dataVolta?: string } = {}) => ({
    eventoId,
    pessoaId: pessoas[nome]!,
    origemCidade: "Manaus (AM)",
    destinoCidade: "Porto Alegre (RS)",
    dataIda: "2027-04-09",
    dataVolta: "2027-04-12",
    ...mudancas,
  });
  const prever = (nome: string, data: string, mudancas: { dataIda?: string; dataVolta?: string } = {}) => salvarVooPrevisto(voo(nome, mudancas), em(data).ator, em(data).agora);
  const pedidosDe = (nome: string) =>
    banco.sql(`select referencia, situacao, andamento, andamento_motivo from eventos.pedido_sdc where evento_id = $1 and pessoa_id = $2 and tipo = 'VOO' order by referencia`, [eventoId, pessoas[nome]]) as Promise<
      { referencia: string; situacao: string; andamento: string | null; andamento_motivo: string | null }[]
    >;
  const previstos = async () => ((await um(`select count(*)::int as linhas from eventos.voo_previsto where evento_id = $1`, [eventoId])).linhas as number);
  const situacoes = async () => Object.fromEntries((await carregarVoosDeQuemVaiDeAviao(eventoId)).map((item) => [Object.entries(pessoas).find(([, id]) => id === item.pessoaId)![0], item.situacao]));

  async function escalar(nome: string, opcoes: { deAviao?: boolean; hotel?: boolean } = {}): Promise<void> {
    const id = (await um(`insert into core.pessoa (nome_completo) values ($1) returning id`, [nome])).id as string;
    await banco.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [id]);
    pessoas[nome] = id;
    const { convocacaoId } = await escalas.porNaVaga({ eventoId, escalaId, pessoaId: id, deAviao: opcoes.deAviao }, em("2026-12-31"));
    if (!opcoes.deAviao) await escalas.atualizarConvocacao({ eventoId, convocacaoId, mudanca: { campo: "deslocamento", deslocamento: "CARONA" } }, em("2026-12-31"));
    if (opcoes.hotel) await escalas.atualizarConvocacao({ eventoId, convocacaoId, mudanca: { campo: "hotel", precisaHotel: true } }, em("2026-12-31"));
  }

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    estado.banco = banco;
    quemMonta = (await um(`insert into core.usuario (email, nome_usuario) values ('time@exemplo.test', 'Quem monta') returning id`)).id as string;
    lider = (await um(`insert into core.usuario (email, nome_usuario) values ('lider@exemplo.test', 'Líder') returning id`)).id as string;
    sdc = { acessoSdcId: (await um(`insert into eventos.acesso_sdc (email, nome, criado_por) values ('agencia@exemplo.test', 'Agência (teste)', $1) returning id`, [quemMonta])).id as string, origem: "LOCAL" };
    const tipo = (await um(`select id from eventos.tipo_evento where sigla = 'IPR' and regra_vagas = '{}'::jsonb`)).id as string;
    eventoId = (await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id) values ('Imersao agencia', 'IMERSAO_AGENCIA', '2027-04-10T12:00:00Z', '2027-04-12T21:00:00Z', 'PLANEJADO', $1) returning id`,
      [tipo],
    )).id as string;
    const staff = (await escalas.carregarMontagem(eventoId))!.funcoes.find((funcao) => funcao.codigo === "STAFF")!.id;
    escalaId = (await escalas.adicionarVagaManual({ eventoId, funcaoId: staff, quantidade: 6 }, em("2026-12-01"))).escalaId;
    await escalar("Vera Voa", { deAviao: true, hotel: true });
    await escalar("Tito Voa", { deAviao: true });
    await escalar("Ana Com Pedido", { deAviao: true });
    await escalar("Caio Carona");
    // A Ana já tinha um pedido de voo feito por fora da escala, antes de ela existir.
    await banco.sql(`insert into eventos.pedido_sdc (tipo, evento_id, pessoa_id, solicitado_por) values ('VOO', $1, $2, $3)`, [eventoId, pessoas["Ana Com Pedido"], quemMonta]);
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("voo previsto: só para quem está na escala como Avião e ainda não tem pedido", async () => {
    await expect(prever("Caio Carona", "2027-01-02")).rejects.toThrow(/não está na escala deste evento como Avião/);
    await expect(prever("Ana Com Pedido", "2027-01-02")).rejects.toThrow(/já tem o pedido SDC-\d+ para este evento/);
    await expect(prever("Vera Voa", "2027-01-02")).resolves.toEqual({ nome: "Vera Voa" });
    expect(await situacoes()).toEqual({ "Vera Voa": "PREVISTO", "Tito Voa": "SEM_DADOS", "Ana Com Pedido": "PEDIDO" });
    // Corrigir é salvar de novo: continua um voo previsto por pessoa.
    await prever("Vera Voa", "2027-01-02", { dataIda: "2027-04-08" });
    expect(await um(`select to_char(data_ida, 'YYYY-MM-DD') as ida, to_char(data_volta, 'YYYY-MM-DD') as volta from eventos.voo_previsto where pessoa_id = $1`, [pessoas["Vera Voa"]])).toEqual({ ida: "2027-04-08", volta: "2027-04-12" });
    expect(await previstos()).toBe(1);
    expect(
      await banco.sql(`select acao, em_nome_de_pessoa_id = $2 as da_vera from eventos.registro_acao where entidade = 'EVENTO' and entidade_id = $1 and acao like 'VOO_PREVISTO%' order by criado_em, id`, [eventoId, pessoas["Vera Voa"]]),
    ).toEqual([
      { acao: "VOO_PREVISTO_PREENCHIDO", da_vera: true },
      { acao: "VOO_PREVISTO_ALTERADO", da_vera: true },
    ]);
  });

  it("a escala de avião só é enviada com o voo de todo mundo preenchido", async () => {
    const envio = escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-04"));
    await expect(envio).rejects.toBeInstanceOf(RegraDeNegocioError);
    await expect(envio).rejects.toThrow(/Preencha o voo de Tito Voa antes de enviar a escala de avião/);
    // Recusado, nada mudou: a trilha continua em montagem.
    expect(await banco.sql(`select 1 from eventos.trilha_escala where evento_id = $1`, [eventoId])).toEqual([]);

    await prever("Tito Voa", "2027-01-04", { dataVolta: undefined });
    await removerVooPrevisto({ eventoId, pessoaId: pessoas["Tito Voa"]! }, em("2027-01-04").ator, em("2027-01-04").agora);
    expect((await situacoes())["Tito Voa"]).toBe("SEM_DADOS");
    await prever("Tito Voa", "2027-01-04", { dataVolta: undefined });
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-04"));
  });

  it("com a trilha na mão da líder o voo previsto fica travado, e a agência ainda não vê nada dele", async () => {
    await expect(prever("Vera Voa", "2027-01-05", { dataIda: "2027-04-07" })).rejects.toThrow(/escala de avião está com a líder/);
    await expect(removerVooPrevisto({ eventoId, pessoaId: pessoas["Tito Voa"]! }, em("2027-01-05").ator, em("2027-01-05").agora)).rejects.toThrow(/escala de avião está com a líder/);
    const naAgencia = await carregarVoosDaSdc({}, new Date("2027-01-05T15:00:00Z"));
    expect(naAgencia.total).toBe(1);
  });

  it("a fila da líder mostra o que a aprovação manda para a agência, e a Hospedagem mostra a trilha de cada pessoa", async () => {
    const agora = new Date("2027-01-05T15:00:00Z");
    const naFila = (await escalas.carregarAprovacaoPorTrilha(agora)).paraAprovar.find((trilha) => trilha.eventoId === eventoId && trilha.tipo === "COM_VOO")!;
    expect(naFila.paraAAgencia).toEqual({
      voos: [
        { nome: "Tito Voa", origemCidade: "Manaus (AM)", destinoCidade: "Porto Alegre (RS)", dataIda: "2027-04-09", dataVolta: null },
        { nome: "Vera Voa", origemCidade: "Manaus (AM)", destinoCidade: "Porto Alegre (RS)", dataIda: "2027-04-08", dataVolta: "2027-04-12" },
      ],
      jaComPedido: { nomes: ["Ana Com Pedido"], emitidos: 0 },
      semDados: [],
    });
    expect(naFila.hotel).toBe(1);

    // Hospedagem: só sinaliza. A Vera (de avião, com hotel) aparece com a trilha dela, ainda na mão da líder.
    const hospedagem = await carregarHospedagem(eventoId, agora);
    expect(hospedagem.equipe.map((pessoa) => pessoa.nome)).toEqual(["Vera Voa"]);
    expect(hospedagem.trilhaDe).toEqual({ [pessoas["Vera Voa"]!]: { tipo: "COM_VOO", status: "AGUARDANDO_APROVACAO" } });
  });

  it("aprovar a escala de avião: o voo previsto vira pedido para a agência, sem duplicar quem já tinha", async () => {
    const aprovada = await escalas.aprovarTrilha({ eventoId, tipo: "COM_VOO" }, em("2027-01-07", lider));
    expect(aprovada.voos.pedidos).toHaveLength(2);
    expect(aprovada.voos.semDados).toBe(0);
    expect(await previstos()).toBe(0);
    expect((await pedidosDe("Ana Com Pedido")).length).toBe(1);
    expect((await pedidosDe("Vera Voa")).map((pedido) => pedido.situacao)).toEqual(["PEDIDO"]);
    expect(await situacoes()).toEqual({ "Vera Voa": "PEDIDO", "Tito Voa": "PEDIDO", "Ana Com Pedido": "PEDIDO" });

    const trechos = (pessoa: string) =>
      banco.sql(
        `select t.sentido, t.origem_cidade, t.destino_cidade, to_char(t.data_desejada, 'YYYY-MM-DD') as dia
           from eventos.trecho_voo t join eventos.pedido_sdc p on p.id = t.pedido_id where p.evento_id = $1 and p.pessoa_id = $2 order by t.sentido`,
        [eventoId, pessoas[pessoa]],
      );
    expect(await trechos("Vera Voa")).toEqual([
      { sentido: "IDA", origem_cidade: "Manaus (AM)", destino_cidade: "Porto Alegre (RS)", dia: "2027-04-08" },
      { sentido: "VOLTA", origem_cidade: "Porto Alegre (RS)", destino_cidade: "Manaus (AM)", dia: "2027-04-12" },
    ]);
    // O Tito foi previsto só com a ida.
    expect((await trechos("Tito Voa")).map((trecho) => (trecho as { sentido: string }).sentido)).toEqual(["IDA"]);
    // O pedido nasce no dia da aprovação, por quem aprovou, ligado à convocação da pessoa.
    expect(
      await um(`select to_char(data_solicitacao, 'YYYY-MM-DD') as dia, solicitado_por = $3 as da_lider, convocacao_id is not null as na_escala from eventos.pedido_sdc where evento_id = $1 and pessoa_id = $2`, [eventoId, pessoas["Vera Voa"], lider]),
    ).toEqual({ dia: "2027-01-07", da_lider: true, na_escala: true });
    expect((await carregarVoosDaSdc({}, new Date("2027-01-07T16:00:00Z"))).total).toBe(3);
  });

  it("reabrir, reenviar e aprovar de novo não cria pedido repetido", async () => {
    await escalas.reabrirTrilha({ eventoId, tipo: "COM_VOO", motivo: "Conferir os voos" }, em("2027-01-08", lider));
    // Com pedido, não há mais voo previsto para preencher: mudar o voo é alterar o pedido.
    await expect(prever("Vera Voa", "2027-01-08")).rejects.toThrow(/já tem o pedido/);
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-08"));
    const aprovada = await escalas.aprovarTrilha({ eventoId, tipo: "COM_VOO" }, em("2027-01-09", lider));
    expect(aprovada.voos).toEqual({ pedidos: [], semDados: 0 });
    expect(await um(`select count(*)::int as pedidos from eventos.pedido_sdc where evento_id = $1 and tipo = 'VOO'`, [eventoId])).toEqual({ pedidos: 3 });
  });

  it("a agência informa que está cuidando ou que travou; o motivo fica no pedido até ela mudar", async () => {
    const [pedido] = await pedidosDe("Vera Voa");
    const agora = new Date("2027-01-10T15:00:00Z");
    await informarAndamento({ referencia: pedido!.referencia, andamento: "EM_ANDAMENTO" }, sdc, agora);
    expect((await pedidosDe("Vera Voa"))[0]).toMatchObject({ andamento: "EM_ANDAMENTO", andamento_motivo: null });
    await informarAndamento({ referencia: pedido!.referencia, andamento: "IMPEDIDO", motivo: "Sem voo direto no dia 08/04." }, sdc, agora);
    expect((await pedidosDe("Vera Voa"))[0]).toMatchObject({ andamento: "IMPEDIDO", andamento_motivo: "Sem voo direto no dia 08/04." });
    // A agência vê o que ela mesma informou.
    const daAgencia = (await carregarVoosDaSdc({}, agora)).grupos.flatMap((mes) => mes.eventos.flatMap((evento) => evento.linhas)).find((item) => item.referencia === pedido!.referencia);
    expect(daAgencia).toMatchObject({ andamento: "IMPEDIDO", andamentoMotivo: "Sem voo direto no dia 08/04." });
    await expect(informarAndamento({ referencia: "SDC-999999", andamento: "EM_ANDAMENTO" }, sdc, agora)).rejects.toThrow(/Pedido não encontrado/);

    // O impedimento sobe para o Painel de controle do time, com o motivo, como pendência para resolver agora.
    const noPainel = (await resumoParaInicio(agora)).find((item) => item.chave === "pedidos-com-impedimento")!;
    expect(noPainel.quantidade).toBe(1);
    expect(noPainel.fila).toEqual([expect.objectContaining({ titulo: `${pedido!.referencia} · voo com impedimento na agência`, urgencia: "agora", eventoId })]);
    expect(noPainel.fila![0]!.detalhe).toContain("Sem voo direto no dia 08/04.");

    expect(
      await banco.sql(
        `select acao, origem, comentario, acesso_sdc_id = $2 as da_agencia from eventos.registro_acao where entidade = 'PEDIDO_SDC' and acao in ('ANDAMENTO_INFORMADO', 'IMPEDIMENTO_INFORMADO') and evento_id = $1 order by criado_em, id`,
        [eventoId, sdc.acessoSdcId],
      ),
    ).toEqual([
      { acao: "ANDAMENTO_INFORMADO", origem: "SDC", comentario: null, da_agencia: true },
      { acao: "IMPEDIMENTO_INFORMADO", origem: "SDC", comentario: "Sem voo direto no dia 08/04.", da_agencia: true },
    ]);
  });

  it("o time informa em nome da agência e limpa; mexer no pedido também limpa o andamento", async () => {
    const pedidoId = (await um(`select id from eventos.pedido_sdc where evento_id = $1 and pessoa_id = $2`, [eventoId, pessoas["Tito Voa"]])).id as string;
    await informarAndamentoDoPedido({ pedidoId, andamento: "IMPEDIDO", motivo: "A agência pediu o documento do passageiro." }, em("2027-01-10").ator, em("2027-01-10").agora);
    expect((await pedidosDe("Tito Voa"))[0]).toMatchObject({ andamento: "IMPEDIDO" });
    await informarAndamentoDoPedido({ pedidoId, andamento: "NENHUM" }, em("2027-01-11").ator, em("2027-01-11").agora);
    expect((await pedidosDe("Tito Voa"))[0]).toMatchObject({ andamento: null, andamento_motivo: null });

    // Compra registrada (aqui direto no banco): o pedido deixa de esperar a agência e não aceita mais andamento.
    await informarAndamentoDoPedido({ pedidoId, andamento: "EM_ANDAMENTO" }, em("2027-01-11").ator, em("2027-01-11").agora);
    await expect(banco.sql(`update eventos.pedido_sdc set situacao = 'EMITIDO', emitido_em = now() where id = $1`, [pedidoId])).rejects.toThrow(/pedido_sdc_andamento_check/);
    await banco.sql(`update eventos.pedido_sdc set situacao = 'EMITIDO', emitido_em = now(), andamento = null, andamento_em = null where id = $1`, [pedidoId]);
    await expect(informarAndamentoDoPedido({ pedidoId, andamento: "EM_ANDAMENTO" }, em("2027-01-12").ator, em("2027-01-12").agora)).rejects.toThrow(/não está esperando a compra/);
  });

  it("cancelar um pedido com impedimento limpa o andamento junto", async () => {
    const [pedido] = await pedidosDe("Vera Voa");
    expect(pedido).toMatchObject({ andamento: "IMPEDIDO" });
    const { cancelarPedido } = await import("../../logistica");
    const pedidoId = (await um(`select id from eventos.pedido_sdc where referencia = $1`, [pedido!.referencia])).id as string;
    await cancelarPedido({ pedidoId, motivo: "A Vera vai de carro." }, em("2027-01-12").ator, em("2027-01-12").agora);
    expect((await pedidosDe("Vera Voa"))[0]).toMatchObject({ situacao: "CANCELADO", andamento: null, andamento_motivo: null });
    // Sem pedido ativo, a Vera volta a aparecer sem dados de voo.
    expect((await situacoes())["Vera Voa"]).toBe("SEM_DADOS");
  });

  it("evento concluído: trilhas aprovadas, voos emitidos e hotel com reserva", async () => {
    const conclusao = async () => (await escalas.carregarConclusaoDoEvento(eventoId))!;
    expect(await conclusao()).toMatchObject({
      concluido: false,
      escala: { aprovada: false, faltam: ["SEM_VOO"] },
      voos: { deAviao: 3, emitidos: 1, ok: false },
      hotel: { precisam: 1, comReserva: 0, naoSeAplica: false, ok: false },
    });

    await escalas.enviarTrilha({ eventoId, tipo: "SEM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-03-02"));
    await escalas.aprovarTrilha({ eventoId, tipo: "SEM_VOO" }, em("2027-03-03", lider));
    expect((await conclusao()).escala).toEqual({ aprovada: true, faltam: [] });
    expect((await conclusao()).concluido).toBe(false);

    // Voos: a Vera ganha pedido de novo e todos são emitidos.
    await banco.sql(`insert into eventos.pedido_sdc (tipo, evento_id, pessoa_id, solicitado_por) values ('VOO', $1, $2, $3)`, [eventoId, pessoas["Vera Voa"], quemMonta]);
    await banco.sql(`update eventos.pedido_sdc set situacao = 'EMITIDO', emitido_em = now() where evento_id = $1 and tipo = 'VOO' and situacao = 'PEDIDO'`, [eventoId]);
    expect(await conclusao()).toMatchObject({ concluido: false, voos: { deAviao: 3, emitidos: 3, ok: true }, hotel: { ok: false } });

    // Hotel: a Vera num quarto, mas a reserva ainda não foi registrada pela agência.
    const pedidoDoHotel = (await um(`insert into eventos.pedido_sdc (tipo, evento_id, solicitado_por) values ('HOSPEDAGEM', $1, $2) returning id`, [eventoId, quemMonta])).id as string;
    const hospedagem = (await um(`insert into eventos.hospedagem (evento_id, pedido_id, check_in, check_out) values ($1, $2, '2027-04-09', '2027-04-12') returning id`, [eventoId, pedidoDoHotel])).id as string;
    const quarto = (await um(`insert into eventos.quarto (hospedagem_id, nome, capacidade) values ($1, 'Quarto 1', 2) returning id`, [hospedagem])).id as string;
    await banco.sql(`insert into eventos.quarto_ocupante (quarto_id, evento_id, pessoa_id) values ($1, $2, $3)`, [quarto, eventoId, pessoas["Vera Voa"]]);
    expect((await conclusao()).hotel).toMatchObject({ precisam: 1, comReserva: 0, ok: false });

    await banco.sql(`update eventos.pedido_sdc set situacao = 'EMITIDO', emitido_em = now() where id = $1`, [pedidoDoHotel]);
    expect(await conclusao()).toMatchObject({ concluido: true, escala: { aprovada: true }, voos: { ok: true }, hotel: { precisam: 1, comReserva: 1, ok: true } });

    // Reabrir uma trilha tira o evento de concluído; cancelado nunca está concluído.
    await escalas.reabrirTrilha({ eventoId, tipo: "SEM_VOO", motivo: "Trocar uma pessoa" }, em("2027-03-05", lider));
    expect((await conclusao()).concluido).toBe(false);
    await escalas.enviarTrilha({ eventoId, tipo: "SEM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-03-05"));
    await escalas.aprovarTrilha({ eventoId, tipo: "SEM_VOO" }, em("2027-03-06", lider));
    expect((await conclusao()).concluido).toBe(true);
    await banco.sql(`update eventos.evento set status = 'CANCELADO' where id = $1`, [eventoId]);
    expect((await conclusao()).concluido).toBe(false);
    expect(await escalas.carregarConclusaoDoEvento("00000000-0000-7000-8000-000000000000")).toBeNull();
  });

  it("papéis: o app preenche e apaga voo previsto; a leitura só lê; o worker só lê (para os avisos de prazo)", async () => {
    const NEGADO = /permission denied/;
    const linha = `insert into eventos.voo_previsto (evento_id, pessoa_id, origem_cidade, destino_cidade, data_ida) values ($1, $2, 'Manaus (AM)', 'Porto Alegre (RS)', '2027-04-09') returning pessoa_id`;
    expect(await banco.comoPapel("app_eventos", linha, [eventoId, pessoas["Caio Carona"]])).toHaveLength(1);
    await expect(banco.comoPapel("app_eventos_leitura", linha, [eventoId, pessoas["Caio Carona"]])).rejects.toThrow(NEGADO);
    expect(await banco.comoPapel("app_eventos_leitura", `select 1 from eventos.voo_previsto`)).toEqual([]);
    // Desde a 0025 o worker lê o voo previsto ("falta o voo de N pessoas" no aviso); continua sem escrever.
    expect(await banco.comoPapel("app_eventos_worker", `select 1 from eventos.voo_previsto`)).toEqual([]);
    await expect(banco.comoPapel("app_eventos_worker", `delete from eventos.voo_previsto`)).rejects.toThrow(NEGADO);
    // Volta antes da ida é recusada também pelo banco.
    await expect(
      banco.sql(`insert into eventos.voo_previsto (evento_id, pessoa_id, origem_cidade, destino_cidade, data_ida, data_volta) values ($1, $2, 'Manaus (AM)', 'Porto Alegre (RS)', '2027-04-09', '2027-04-08')`, [eventoId, pessoas["Caio Carona"]]),
    ).rejects.toThrow(/voo_previsto_datas_check/);
  });
});
