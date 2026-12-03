import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { salvarVooPrevisto } from "../../logistica";
import * as escalas from "..";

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

// A trilha em etapas (docs/07 §4.18). Evento de 10/04 a 12/04/2027, fora do polo de casa: tem a frente do avião.
describe.skipIf(!TEST_DATABASE_URL)("trilha em etapas do evento", () => {
  let banco: BancoDeTeste;
  let quemMonta: string;
  let lider: string;
  let eventoId: string;
  let escalaId: string;
  const pessoas: Record<string, string> = {};

  const em = (data: string, usuarioId = quemMonta) => ({ ator: { usuarioId, pessoaId: null, origem: "LOCAL" as const }, agora: new Date(`${data}T15:00:00Z`) });
  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const trilha = async (data: string) => {
    const etapas = (await escalas.carregarEtapasDoEvento(eventoId, em(data).agora))!;
    return { ...etapas, resumo: etapas.etapas.map((etapa) => `${etapa.nome}: ${etapa.estado}`) };
  };
  const pessoa = async (nome: string) => {
    const id = (await um(`insert into core.pessoa (nome_completo) values ($1) returning id`, [nome])).id as string;
    await banco.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [id]);
    pessoas[nome] = id;
    return id;
  };

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    estado.banco = banco;
    quemMonta = (await um(`insert into core.usuario (email, nome_usuario) values ('time@exemplo.test', 'Juliana') returning id`)).id as string;
    lider = (await um(`insert into core.usuario (email, nome_usuario) values ('lider@exemplo.test', 'Patricia') returning id`)).id as string;
    const tipo = (await um(`select id from eventos.tipo_evento where sigla = 'IPR' and regra_vagas = '{}'::jsonb`)).id as string;
    eventoId = (await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id) values ('Imersao etapas', 'IMERSAO_ETAPAS', '2027-04-10T12:00:00Z', '2027-04-12T21:00:00Z', 'PLANEJADO', $1) returning id`,
      [tipo],
    )).id as string;
    for (const nome of ["Vera Voa", "Caio Carona"]) await pessoa(nome);
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("sem vagas, só a etapa Vagas está aberta; com uma vaga sem confirmar, ninguém entra na escala", async () => {
    expect((await trilha("2026-12-01")).resumo).toEqual([
      "Vagas: ABERTA",
      "Escala: TRAVADA",
      "Aprovação: TRAVADA",
      "Escala de avião: TRAVADA",
      "Aprovação do avião: TRAVADA",
      "Voos: TRAVADA",
      "Comunicação: TRAVADA",
      "Logística: TRAVADA",
    ]);
    const staff = (await escalas.carregarMontagem(eventoId))!.funcoes.find((funcao) => funcao.codigo === "STAFF")!.id;
    escalaId = (await escalas.adicionarVagaManual({ eventoId, funcaoId: staff, quantidade: 4 }, em("2026-12-01"))).escalaId;
    // Função adicionada à mão já nasce confirmada: Vagas ganha o check sozinha e as duas frentes abrem.
    expect(await trilha("2026-12-01")).toMatchObject({ atual: "ESCALA_AVIAO", emParalelo: ["ESCALA"], comAviao: true });

    // Mudar o número tira a confirmação: a etapa Vagas reabre e a Escala trava.
    await escalas.alterarVagas({ eventoId, escalaId, quantidade: 6 }, em("2026-12-02"));
    const reaberta = await trilha("2026-12-02");
    expect(reaberta.resumo.slice(0, 2)).toEqual(["Vagas: ABERTA", "Escala: TRAVADA"]);
    expect(reaberta.etapas[0]!.itens[0]).toMatchObject({ ok: false, detalhe: "Confirme o número de vagas de: Staff." });
    await expect(escalas.porNaVaga({ eventoId, escalaId, pessoaId: pessoas["Vera Voa"]!, deAviao: true }, em("2026-12-02"))).rejects.toThrow(
      /A etapa Escala abre quando as vagas estiverem confirmadas\. Confirme o número de vagas de: Staff\./,
    );

    await escalas.confirmarVagas({ eventoId, linhas: [{ escalaId, quantidade: 6 }] }, em("2026-12-02"));
    expect((await trilha("2026-12-02")).resumo[0]).toBe("Vagas: FEITA");
  });

  it("a Escala de avião não espera a Escala: vai até Voos enquanto a Escala segue no ritmo dela", async () => {
    await escalas.porNaVaga({ eventoId, escalaId, pessoaId: pessoas["Vera Voa"]!, deAviao: true }, em("2026-12-20"));
    const caio = await escalas.porNaVaga({ eventoId, escalaId, pessoaId: pessoas["Caio Carona"]! }, em("2026-12-20"));
    await escalas.atualizarConvocacao({ eventoId, convocacaoId: caio.convocacaoId, mudanca: { campo: "deslocamento", deslocamento: "CARONA" } }, em("2026-12-20"));

    const montando = await trilha("2027-01-02");
    expect(montando.etapas.find((etapa) => etapa.chave === "ESCALA_AVIAO")).toMatchObject({
      estado: "ABERTA",
      legenda: "Em andamento",
      prazo: { prazo: "2027-01-05", dias: 3, situacao: "NO_PRAZO" },
      itens: [expect.objectContaining({ ok: true }), { ok: false, texto: "Voo de todos preenchido", detalhe: "Falta o voo de 1 pessoa." }],
    });
    // A frente local ainda não liberou (D-40 = 01/03): dá para montar antes, sem prazo correndo.
    expect(montando.etapas.find((etapa) => etapa.chave === "ESCALA")).toMatchObject({ estado: "ABERTA", legenda: "Em andamento", liberaEm: "2027-03-01", prazo: null });
    expect(montando).toMatchObject({ atual: "ESCALA_AVIAO", emParalelo: ["ESCALA"] });

    await salvarVooPrevisto({ eventoId, pessoaId: pessoas["Vera Voa"]!, origemCidade: "Manaus (AM)", destinoCidade: "Porto Alegre (RS)", dataIda: "2027-04-09", dataVolta: "2027-04-12" }, em("2027-01-03").ator, em("2027-01-03").agora);
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-04"));
    expect((await trilha("2027-01-04")).resumo.slice(3, 6)).toEqual(["Escala de avião: FEITA", "Aprovação do avião: ABERTA", "Voos: TRAVADA"]);

    await escalas.aprovarTrilha({ eventoId, tipo: "COM_VOO" }, em("2027-01-05", lider));
    const comVoos = await trilha("2027-01-05");
    expect(comVoos.resumo).toEqual([
      "Vagas: FEITA",
      "Escala: ABERTA",
      "Aprovação: TRAVADA",
      "Escala de avião: FEITA",
      "Aprovação do avião: FEITA",
      "Voos: ABERTA",
      "Comunicação: TRAVADA",
      "Logística: TRAVADA",
    ]);
    expect(comVoos.etapas[4]).toMatchObject({ legenda: "Aprovada em 05/01" });
    expect(comVoos.etapas[5]).toMatchObject({ legenda: "0 de 1 emitidos", destaque: "ATENCAO" });
    // O voo ainda com a agência não segura a frente local: a etapa do time é a atual.
    expect(comVoos).toMatchObject({ atual: "ESCALA", emParalelo: ["VOOS"], concluido: false, feitas: 3 });

    // A local é enviada e aprovada com o voo ainda aberto, e a Comunicação abre com as duas aprovações.
    await escalas.enviarTrilha({ eventoId, tipo: "SEM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-03-02"));
    await escalas.aprovarTrilha({ eventoId, tipo: "SEM_VOO" }, em("2027-03-03", lider));
    const aprovadas = await trilha("2027-03-03");
    expect(aprovadas.resumo.slice(1)).toEqual(["Escala: FEITA", "Aprovação: FEITA", "Escala de avião: FEITA", "Aprovação do avião: FEITA", "Voos: ABERTA", "Comunicação: ABERTA", "Logística: TRAVADA"]);
    expect(aprovadas).toMatchObject({ atual: "COMUNICACAO", emParalelo: ["VOOS"] });
  });

  it("voo emitido e copys enviadas: as etapas ganham o check sozinhas e o evento fica concluído", async () => {
    await banco.sql(`update eventos.pedido_sdc set situacao = 'EMITIDO', emitido_em = now(), valor_centavos = 100000, retorno_registrado_por = $2, data_compra = data_solicitacao where evento_id = $1`, [eventoId, quemMonta]);
    expect((await trilha("2027-03-04")).resumo[5]).toBe("Voos: FEITA");
    // A Logística, sem ninguém precisando de hotel, só ganha o check depois da Comunicação.
    expect((await trilha("2027-03-04")).resumo.slice(6)).toEqual(["Comunicação: ABERTA", "Logística: TRAVADA"]);
    await banco.sql(`update eventos.evento set status_escala = 'COMUNICADA' where id = $1`, [eventoId]);
    expect(await trilha("2027-03-05")).toMatchObject({ concluido: true, feitas: 8, atual: null });
  });

  it("reabrir a escala de avião reabre só as etapas dela", async () => {
    await banco.sql(`update eventos.evento set status_escala = 'APROVADA' where id = $1`, [eventoId]);
    await escalas.reabrirTrilha({ eventoId, tipo: "COM_VOO", motivo: "Trocar a Vera." }, em("2027-03-06", lider));
    expect((await trilha("2027-03-06")).resumo).toEqual([
      "Vagas: FEITA",
      "Escala: FEITA",
      "Aprovação: FEITA",
      "Escala de avião: ABERTA",
      "Aprovação do avião: TRAVADA",
      "Voos: TRAVADA",
      "Comunicação: TRAVADA",
      "Logística: TRAVADA",
    ]);
  });

  it("Masterclass não tem trilha", async () => {
    const tipoMc = (await um(`select id from eventos.tipo_evento where sigla = 'MC' limit 1`)).id as string;
    const masterclass = (await um(
      `insert into eventos.evento (nome, inicio, fim, status, tipo_evento_id) values ('Masterclass etapas', '2027-05-10T22:00:00Z', '2027-05-11T01:00:00Z', 'PLANEJADO', $1) returning id`,
      [tipoMc],
    )).id as string;
    expect(await escalas.carregarEtapasDoEvento(masterclass, em("2027-01-01").agora)).toBeNull();
  });
});
