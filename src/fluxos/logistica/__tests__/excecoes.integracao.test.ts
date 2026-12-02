import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { tratarExcecaoDoEvento } from "@/jobs/excecoes-do-evento";
import type { ExcecaoDoEvento } from "@/modules/eventos";
import { registrarCompraDeVooPelaSdcSchema } from "@/modules/logistica";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { carregarAvisos } from "../../avisos";
import * as escalas from "../../escalas";
import { registrarCompraDeVoo } from "../../sdc";
import { alterarPedido, cancelarPedido, carregarPedidosParaRevisar, manterPedidoComoEsta, resumoParaInicio, salvarVooPrevisto } from "..";

const estado = vi.hoisted(() => ({ banco: null as BancoDeTeste | null }));

// Os fluxos abrem a transação por @/fluxos/_base; aqui ela vai para o banco descartável do teste.
vi.mock("@/fluxos/_base", async (original) => {
  const base = await original<typeof import("@/fluxos/_base")>();
  return {
    ...base,
    transacao: async (_ator: unknown, trabalho: (tx: never) => Promise<unknown>) => (await import("@/fluxos/_base/banco")).transacaoNoBanco(estado.banco!.db, trabalho as never),
    bancoParaLeitura: async () => estado.banco!.db,
    bancoParaEscrita: async () => estado.banco!.db,
  };
});

// Fase 6 (docs/07 §4.14). Evento de 10/04 a 12/04/2027; três pessoas de avião, trilha com voo aprovada: 3 pedidos na agência.
describe.skipIf(!TEST_DATABASE_URL)("exceções: reabrir, pedidos para revisar, data alterada e evento cancelado", () => {
  let banco: BancoDeTeste;
  let worker: ReturnType<BancoDeTeste["dbComoPapel"]>;
  let quemMonta: string;
  let colega: string;
  let lider: string;
  let sdc: { acessoSdcId: string; origem: "LOCAL" };
  let eventoId: string;
  const pessoas: Record<string, string> = {};
  const convocacoes: Record<string, string> = {};

  const em = (data: string, usuarioId = quemMonta) => ({ ator: { usuarioId, pessoaId: null, origem: "LOCAL" as const }, agora: new Date(`${data}T15:00:00Z`) });
  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const doTime = (usuarioId: string) => ({ usuarioId, perfis: ["EVENTOS_TIME"] });
  const daAgencia = () => ({ acessoSdcId: sdc.acessoSdcId });
  const avisosDe = async (leitor: Parameters<typeof carregarAvisos>[0], tipo: string) => (await carregarAvisos(leitor, {})).avisos.filter((aviso) => aviso.tipo === tipo);
  const pedidoDe = async (nome: string) =>
    (await um(
      `select id, referencia, situacao, revisar_motivo, revisar_detalhe, revisar_em is not null as marcado, atualizado_em from eventos.pedido_sdc where evento_id = $1 and pessoa_id = $2`,
      [eventoId, pessoas[nome]],
    )) as { id: string; referencia: string; situacao: string; revisar_motivo: string | null; revisar_detalhe: string | null; marcado: boolean; atualizado_em: Date };
  const registros = async (acao: string) =>
    (await banco.sql(`select origem, comentario, dados from eventos.registro_acao where evento_id = $1 and acao = $2 order by criado_em, id`, [eventoId, acao])) as { origem: string; comentario: string | null; dados: Record<string, unknown> }[];
  // Como o job: a exceção é tratada com o papel do worker, na transação que gravou a mudança do evento.
  const tratar = (excecao: Partial<ExcecaoDoEvento>, data: string) =>
    worker.db.transaction((tx) => tratarExcecaoDoEvento(tx, eventoId, { codigo: "IMERSAO_EXCECOES", nome: "Imersao excecoes", data: null, cancelou: false, voltou: false, ...excecao }, new Date(`${data}T09:00:00Z`)));

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    estado.banco = banco;
    worker = banco.dbComoPapel("app_eventos_worker");
    quemMonta = (await um(`insert into core.usuario (email, nome_usuario) values ('time@exemplo.test', 'Juliana') returning id`)).id as string;
    colega = (await um(`insert into core.usuario (email, nome_usuario) values ('colega@exemplo.test', 'Colega') returning id`)).id as string;
    lider = (await um(`insert into core.usuario (email, nome_usuario) values ('lider@exemplo.test', 'Patricia') returning id`)).id as string;
    sdc = { acessoSdcId: (await um(`insert into eventos.acesso_sdc (email, nome, criado_por) values ('agencia@exemplo.test', 'Agência (teste)', $1) returning id`, [quemMonta])).id as string, origem: "LOCAL" };
    const tipo = (await um(`select id from eventos.tipo_evento where sigla = 'IPR' and regra_vagas = '{}'::jsonb`)).id as string;
    eventoId = (await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id) values ('Imersao excecoes', 'IMERSAO_EXCECOES', '2027-04-10T12:00:00Z', '2027-04-12T21:00:00Z', 'PLANEJADO', $1) returning id`,
      [tipo],
    )).id as string;
    const staff = (await escalas.carregarMontagem(eventoId))!.funcoes.find((funcao) => funcao.codigo === "STAFF")!.id;
    const escalaId = (await escalas.adicionarVagaManual({ eventoId, funcaoId: staff, quantidade: 6 }, em("2026-12-01"))).escalaId;
    for (const nome of ["Vera Voa", "Tito Voa", "Lia Voa"]) {
      const id = (await um(`insert into core.pessoa (nome_completo) values ($1) returning id`, [nome])).id as string;
      await banco.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [id]);
      pessoas[nome] = id;
      convocacoes[nome] = (await escalas.porNaVaga({ eventoId, escalaId, pessoaId: id, deAviao: true }, em("2026-12-20"))).convocacaoId;
      await salvarVooPrevisto({ eventoId, pessoaId: id, origemCidade: "Manaus (AM)", destinoCidade: "Porto Alegre (RS)", dataIda: "2027-04-09", dataVolta: "2027-04-12" }, em("2027-01-02").ator, em("2027-01-02").agora);
    }
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-04"));
    await escalas.aprovarTrilha({ eventoId, tipo: "COM_VOO" }, em("2027-01-05", lider));
  }, 60_000);

  afterAll(async () => {
    await worker?.encerrar();
    await banco?.encerrar();
  });

  it("reabrir a trilha aprovada pede o motivo, avisa o time e deixa a marca de quem reabriu", async () => {
    await expect(escalas.reabrirTrilha({ eventoId, tipo: "COM_VOO", motivo: "  " }, em("2027-01-06", lider))).rejects.toThrow(/Escreva o motivo para reabrir/);
    expect((await escalas.carregarTrilhasDoEvento(eventoId, em("2027-01-06").agora))!.trilhas.find((trilha) => trilha.tipo === "COM_VOO")).toMatchObject({ estado: "APROVADA", reabertura: null });

    await escalas.reabrirTrilha({ eventoId, tipo: "COM_VOO", motivo: "O Tito não vai mais." }, em("2027-01-06", lider));
    const trilha = (await escalas.carregarTrilhasDoEvento(eventoId, em("2027-01-06").agora))!.trilhas.find((item) => item.tipo === "COM_VOO")!;
    expect(trilha).toMatchObject({ estado: "EM_PREENCHIMENTO", reabertura: { motivo: "O Tito não vai mais.", por: "Patricia" } });
    expect(await avisosDe(doTime(colega), "TRILHA_REABERTA")).toEqual([
      expect.objectContaining({ titulo: "Reaberta · IMERSAO_EXCECOES · escala de avião", detalhe: "“O Tito não vai mais.” Reaberta por Patricia. O prazo de envio continua 05/01.", href: `/eventos/${eventoId}/escala` }),
    ]);
    // Reabrir não mexe nos pedidos que já estão com a agência.
    expect(await carregarPedidosParaRevisar({ eventoId })).toEqual([]);
  });

  it("sair da escala e deixar de ir de avião marcam o pedido para revisar, sem cancelar nada", async () => {
    const saiu = await escalas.tirarDaVaga({ eventoId, convocacaoId: convocacoes["Tito Voa"]! }, em("2027-01-06"));
    const tito = await pedidoDe("Tito Voa");
    expect(saiu.pedidosParaRevisar).toEqual([tito.referencia]);
    expect(tito).toMatchObject({ situacao: "PEDIDO", revisar_motivo: "SAIU_DA_ESCALA", revisar_detalhe: null, marcado: true });

    const trocou = await escalas.atualizarConvocacao({ eventoId, convocacaoId: convocacoes["Vera Voa"]!, mudanca: { campo: "deslocamento", deslocamento: "ONIBUS" } }, em("2027-01-06"));
    const vera = await pedidoDe("Vera Voa");
    expect(trocou.pedidosParaRevisar).toEqual([vera.referencia]);
    expect(vera).toMatchObject({ situacao: "PEDIDO", revisar_motivo: "DEIXOU_DE_VOAR" });
    // Quem não mudou continua sem marca.
    expect(await pedidoDe("Lia Voa")).toMatchObject({ revisar_motivo: null, marcado: false });

    const paraRevisar = await carregarPedidosParaRevisar({ eventoId });
    expect(paraRevisar.map((pedido) => `${pedido.pessoaNome}: ${pedido.motivo}`).sort()).toEqual(["Tito Voa: SAIU_DA_ESCALA", "Vera Voa: DEIXOU_DE_VOAR"]);
    expect(paraRevisar[0]).toMatchObject({ tipo: "VOO", situacao: "PEDIDO", detalhe: null, evento: { id: eventoId, codigo: "IMERSAO_EXCECOES" } });
    // O aviso vai para o time todo, inclusive para quem fez a troca: o pedido é uma pendência nova.
    for (const leitor of [doTime(colega), doTime(quemMonta)]) {
      expect((await avisosDe(leitor, "PEDIDO_PARA_REVISAR")).map((aviso) => aviso.detalhe).sort()).toEqual([
        "Tito Voa · Saiu da escala. Nada foi cancelado: decida entre alterar, cancelar ou manter.",
        "Vera Voa · Deixou de ir de avião. Nada foi cancelado: decida entre alterar, cancelar ou manter.",
      ]);
    }
    expect((await registros("REVISAO_PEDIDA")).map((registro) => registro.dados.motivo).sort()).toEqual(["DEIXOU_DE_VOAR", "SAIU_DA_ESCALA"]);

    // No Painel de controle: uma linha por evento, com os dois pedidos.
    const noPainel = (await resumoParaInicio(em("2027-01-06").agora)).find((item) => item.chave === "pedidos-para-revisar")!;
    expect(noPainel.quantidade).toBe(2);
    expect(noPainel.fila).toEqual([expect.objectContaining({ titulo: "2 pedidos para revisar · IMERSAO_EXCECOES", href: `/eventos/${eventoId}`, urgencia: "agora", quantidade: 2 })]);
  });

  it("manter pede justificativa; alterar e cancelar tiram a marca e avisam a agência", async () => {
    const tito = await pedidoDe("Tito Voa");
    await expect(manterPedidoComoEsta({ pedidoId: tito.id, justificativa: " " }, em("2027-01-07").ator)).rejects.toThrow(/Escreva por que o pedido fica como está/);
    await manterPedidoComoEsta({ pedidoId: tito.id, justificativa: "O Tito vai como convidado, fora da escala." }, em("2027-01-07").ator);
    expect(await pedidoDe("Tito Voa")).toMatchObject({ situacao: "PEDIDO", revisar_motivo: null, revisar_detalhe: null, marcado: false });
    expect(await registros("REVISAO_MANTIDA")).toEqual([{ origem: "USUARIO", comentario: "O Tito vai como convidado, fora da escala.", dados: { motivo: "SAIU_DA_ESCALA" } }]);
    await expect(manterPedidoComoEsta({ pedidoId: tito.id, justificativa: "De novo." }, em("2027-01-07").ator)).rejects.toThrow(/não está marcado para revisar/);

    const vera = await pedidoDe("Vera Voa");
    await cancelarPedido({ pedidoId: vera.id, motivo: "A Vera vai de ônibus." }, em("2027-01-07").ator, em("2027-01-07").agora);
    expect(await pedidoDe("Vera Voa")).toMatchObject({ situacao: "CANCELADO", revisar_motivo: null, marcado: false });
    expect(await avisosDe(daAgencia(), "PEDIDO_CANCELADO")).toEqual([
      expect.objectContaining({ titulo: `Pedido cancelado pelo time · ${vera.referencia}`, detalhe: "Vera Voa · IMERSAO_EXCECOES. “A Vera vai de ônibus.”", href: "/sdc/voos" }),
    ]);

    const lia = await pedidoDe("Lia Voa");
    await alterarPedido({ pedidoId: lia.id, observacaoTime: "Prefere voo de manhã.", atualizadoEm: lia.atualizado_em.toISOString() }, em("2027-01-07").ator, em("2027-01-07").agora);
    expect(await avisosDe(daAgencia(), "PEDIDO_ALTERADO")).toEqual([
      expect.objectContaining({ titulo: `Pedido alterado pelo time · ${lia.referencia}`, detalhe: "Lia Voa · IMERSAO_EXCECOES. Confira o pedido antes de comprar.", href: "/sdc/voos" }),
    ]);
    // Quem mexeu foi o time: ele não recebe aviso do próprio pedido.
    expect(await avisosDe(doTime(colega), "PEDIDO_ALTERADO")).toEqual([]);
    expect(await carregarPedidosParaRevisar({ eventoId })).toEqual([]);
  });

  it("a data do evento muda: a aprovação continua valendo, os prazos que faltam são recalculados e os pedidos ficam para revisar", async () => {
    // A trilha com voo volta a estar aprovada (só a Lia de avião) antes de a data mudar.
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-08"));
    await escalas.aprovarTrilha({ eventoId, tipo: "COM_VOO" }, em("2027-01-08", lider));
    expect(await carregarPedidosParaRevisar({ eventoId })).toEqual([]);
    expect((await escalas.carregarExcecoesDoEvento(eventoId, em("2027-01-08").agora)).dataAlterada).toBeNull();

    // A sincronização grava a data nova e trata a exceção na mesma transação.
    await banco.sql(`update eventos.evento set inicio = '2027-04-17T12:00:00Z', fim = '2027-04-19T21:00:00Z' where id = $1`, [eventoId]);
    const data = { de: { inicio: "2027-04-10", fim: "2027-04-12" }, para: { inicio: "2027-04-17", fim: "2027-04-19" } };
    await tratar({ data }, "2027-01-09");

    const oQueMudou = "Era de 10/04 a 12/04, agora é de 17/04 a 19/04.";
    // Todo pedido ativo do evento ganha a marca; o cancelado, não.
    expect(await pedidoDe("Tito Voa")).toMatchObject({ situacao: "PEDIDO", revisar_motivo: "DATA_DO_EVENTO_MUDOU", revisar_detalhe: oQueMudou });
    expect(await pedidoDe("Lia Voa")).toMatchObject({ situacao: "PEDIDO", revisar_motivo: "DATA_DO_EVENTO_MUDOU", revisar_detalhe: oQueMudou });
    expect(await pedidoDe("Vera Voa")).toMatchObject({ situacao: "CANCELADO", revisar_motivo: null });
    expect(await registros("DATA_ALTERADA")).toEqual([{ origem: "SISTEMA", comentario: null, dados: { ...data, origem: "sincronização com o IAM Control" } }]);
    expect(await avisosDe(doTime(colega), "DATA_DO_EVENTO_MUDOU")).toEqual([
      expect.objectContaining({ titulo: "A data mudou · IMERSAO_EXCECOES", detalhe: `${oQueMudou} Os prazos das etapas que faltam foram recalculados e 2 pedidos ficaram para revisar.`, href: `/eventos/${eventoId}` }),
    ]);

    const agora = em("2027-01-09").agora;
    const trilhas = (await escalas.carregarTrilhasDoEvento(eventoId, agora))!.trilhas;
    expect(trilhas.find((trilha) => trilha.tipo === "COM_VOO")).toMatchObject({ estado: "APROVADA" });
    const excecoes = await escalas.carregarExcecoesDoEvento(eventoId, agora);
    expect(excecoes.dataAlterada).toMatchObject(data);
    expect(excecoes.paraRevisar.map((pedido) => pedido.pessoaNome).sort()).toEqual(["Lia Voa", "Tito Voa"]);
    const prazo = (tipo: string, etapa: string) => excecoes.dataAlterada!.prazos.find((item) => item.tipo === tipo && item.etapa === etapa)!;
    // O que já foi feito não é recalculado; o que falta conta do novo começo (sem voo: D-37 e D-35).
    expect(prazo("COM_VOO", "ENVIO")).toMatchObject({ era: "2027-01-05", novo: null, feita: expect.objectContaining({ dia: "2027-01-08" }) });
    expect(prazo("COM_VOO", "APROVACAO")).toMatchObject({ era: "2027-01-10", novo: null });
    expect(prazo("SEM_VOO", "ENVIO")).toMatchObject({ era: "2027-03-04", novo: "2027-03-11", feita: null });
    expect(prazo("SEM_VOO", "APROVACAO")).toMatchObject({ era: "2027-03-06", novo: "2027-03-13", feita: null });

    // A mesma exceção de novo (a rodada repetida) não marca de novo quem o time já resolveu... nem duplica a marca.
    const tito = await pedidoDe("Tito Voa");
    await manterPedidoComoEsta({ pedidoId: tito.id, justificativa: "O voo dele serve para a data nova." }, em("2027-01-09").ator);
    expect((await carregarPedidosParaRevisar({ eventoId })).map((pedido) => pedido.pessoaNome)).toEqual(["Lia Voa"]);
  });

  it("evento cancelado: os pedidos ficam para revisar, a agência é avisada e não registra compra; se o evento volta, a marca sai", async () => {
    await banco.sql(`update eventos.evento set status = 'CANCELADO' where id = $1`, [eventoId]);
    await tratar({ cancelou: true }, "2027-01-10");

    // A marca do cancelamento vale sobre a da data, e alcança também o pedido que o time tinha mantido.
    expect(await pedidoDe("Tito Voa")).toMatchObject({ situacao: "PEDIDO", revisar_motivo: "EVENTO_CANCELADO", revisar_detalhe: null });
    expect(await pedidoDe("Lia Voa")).toMatchObject({ situacao: "PEDIDO", revisar_motivo: "EVENTO_CANCELADO" });
    expect(await registros("EVENTO_CANCELADO")).toEqual([{ origem: "SISTEMA", comentario: null, dados: { origem: "sincronização com o IAM Control" } }]);
    expect(await avisosDe(daAgencia(), "EVENTO_CANCELADO")).toEqual([
      expect.objectContaining({ titulo: "Evento cancelado · IMERSAO_EXCECOES", detalhe: "Não compre: 2 pedidos estão em revisão pelo time de eventos.", href: "/sdc/voos" }),
    ]);
    expect((await avisosDe(doTime(colega), "PEDIDO_PARA_REVISAR"))[0]).toMatchObject({ titulo: "Revisar 2 pedidos · IMERSAO_EXCECOES", detalhe: "Evento cancelado. Nada foi cancelado: decida entre alterar, cancelar ou manter." });

    const lia = await pedidoDe("Lia Voa");
    const compra = registrarCompraDeVooPelaSdcSchema.parse({
      referencia: lia.referencia,
      valorCentavos: "980,00",
      trechos: [
        { sentido: "IDA", companhia: "Azul", numeroVoo: "AD4120", localizador: "KXQ7PZ", partidaEm: "2027-04-16T08:10", chegadaEm: "2027-04-16T11:45" },
        { sentido: "VOLTA", companhia: "Azul", numeroVoo: "AD4121", localizador: "KXQ7PZ", partidaEm: "2027-04-19T19:20", chegadaEm: "2027-04-19T22:05" },
      ],
    });
    await expect(registrarCompraDeVoo(compra, sdc, em("2027-01-11").agora)).rejects.toThrow(/a compra está suspensa/);
    expect(await pedidoDe("Lia Voa")).toMatchObject({ situacao: "PEDIDO" });

    // O evento volta a valer: a marca de cancelado sai sozinha e a agência pode comprar.
    await banco.sql(`update eventos.evento set status = 'PLANEJADO' where id = $1`, [eventoId]);
    await tratar({ voltou: true }, "2027-01-12");
    expect(await carregarPedidosParaRevisar({ eventoId })).toEqual([]);
    expect(await registros("EVENTO_REATIVADO")).toHaveLength(1);
    await registrarCompraDeVoo(compra, sdc, em("2027-01-12").agora);
    expect(await pedidoDe("Lia Voa")).toMatchObject({ situacao: "EMITIDO", revisar_motivo: null });
  });

  it("papéis: o worker só grava as três colunas da marca; o banco recusa motivo inventado, marca pela metade e marca em pedido cancelado", async () => {
    const NEGADO = /permission denied/;
    const comoWorker = (texto: string, params: unknown[] = []) => banco.comoPapel("app_eventos_worker", texto, params);
    expect(await comoWorker(`update eventos.pedido_sdc set revisar_motivo = 'EVENTO_CANCELADO', revisar_detalhe = null, revisar_em = now() where evento_id = $1 and situacao <> 'CANCELADO' returning id`, [eventoId])).toHaveLength(2);
    expect(await comoWorker(`update eventos.pedido_sdc set revisar_motivo = null, revisar_detalhe = null, revisar_em = null where evento_id = $1 returning id`, [eventoId])).toHaveLength(3);
    await expect(comoWorker(`update eventos.pedido_sdc set situacao = 'CANCELADO' where evento_id = $1`, [eventoId])).rejects.toThrow(NEGADO);
    await expect(comoWorker(`update eventos.pedido_sdc set revisar_motivo = null, atualizado_em = now() where evento_id = $1`, [eventoId])).rejects.toThrow(NEGADO);
    await expect(comoWorker(`delete from eventos.pedido_sdc where evento_id = $1`, [eventoId])).rejects.toThrow(NEGADO);
    await expect(banco.comoPapel("app_eventos_leitura", `update eventos.pedido_sdc set revisar_motivo = null where evento_id = $1`, [eventoId])).rejects.toThrow(NEGADO);
    await expect(banco.sql(`update eventos.pedido_sdc set revisar_motivo = 'INVENTADO', revisar_em = now() where evento_id = $1`, [eventoId])).rejects.toThrow(/pedido_sdc_revisar_check/);
    await expect(banco.sql(`update eventos.pedido_sdc set revisar_motivo = 'SAIU_DA_ESCALA', revisar_em = null where evento_id = $1`, [eventoId])).rejects.toThrow(/pedido_sdc_revisar_check/);
    await expect(banco.sql(`update eventos.pedido_sdc set revisar_motivo = 'SAIU_DA_ESCALA', revisar_em = now() where evento_id = $1 and situacao = 'CANCELADO'`, [eventoId])).rejects.toThrow(/pedido_sdc_revisar_check/);
  });
});
