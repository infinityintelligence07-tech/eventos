import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type * as Base from "@/fluxos/_base";
import { RegraDeNegocioError } from "@/fluxos/_base";
import { MENSAGEM_DE_EVENTO_CANCELADO } from "@/modules/disponibilidade";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import {
  abrirEnquete,
  alterarEnquete,
  carregarEnquete,
  carregarEnqueteParaResponder,
  carregarNovaEnquete,
  encerrarEnquete,
  listarEnquetes,
  registrarDisponibilidade,
  responderEnquete,
  resumoParaInicio,
} from "..";

// A guarda de escrita tem testes próprios (src/fluxos/_base); aqui o fluxo roda direto no banco descartável.
const teste = vi.hoisted(() => ({ banco: null as BancoDeTeste | null }));
vi.mock("@/fluxos/_base", async (importOriginal) => {
  const real = await importOriginal<typeof Base>();
  return {
    ...real,
    bancoParaLeitura: async () => teste.banco!.db,
    // A transação real (limite e "sem registro, desfaz"), no banco de teste.
    transacao: async (_ator: unknown, trabalho: (tx: never) => Promise<unknown>) => (await import("@/fluxos/_base/banco")).transacaoNoBanco(teste.banco!.db, trabalho as never),
  };
});

describe.skipIf(!TEST_DATABASE_URL)("fluxos da Disponibilidade no banco", () => {
  const agora = new Date("2026-11-01T15:00:00Z");
  let usuarioId: string;
  const ator = () => ({ usuarioId, pessoaId: null, origem: "LOCAL" as const });
  let ana: string;
  let bruno: string;
  let inativa: string;
  let confronto: string;
  let asm: string;
  let cancelado: string;

  const um = async (texto: string, params: unknown[] = []) => ((await teste.banco!.sql(texto, params)) as Record<string, string>[])[0]!;

  async function staff(nome: string, ativo = true): Promise<string> {
    const { id } = await um(`insert into core.pessoa (nome_completo, ativo) values ($1, $2) returning id`, [nome, ativo]);
    await teste.banco!.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [id]);
    return id!;
  }

  async function evento(nome: string, codigo: string, inicio: string, status = "PLANEJADO"): Promise<string> {
    return (
      await um(`insert into eventos.evento (nome, codigo, inicio, fim, status) values ($1, $2, $3::timestamptz, $3::timestamptz + interval '1 day', $4) returning id`, [
        nome,
        codigo,
        inicio,
        status,
      ])
    ).id!;
  }

  beforeAll(async () => {
    teste.banco = await criarBancoDeTeste();
    usuarioId = (await um(`insert into core.usuario (email) values ('time@exemplo.test') returning id`)).id!;
    ana = await staff("Ana Teste");
    bruno = await staff("Bruno Teste");
    inativa = await staff("Inativa Teste", false);
    const { id: poloId } = await um(`insert into core.polo (codigo, nome) values ('AM', 'Americana') returning id`);
    await teste.banco.sql(`insert into core.vinculo (pessoa_id, tipo, polo_id, data_inicio, status) values ($1, 'STAFF', $2, '2025-01-01', 'ATIVO')`, [ana, poloId]);
    confronto = await evento("Confronto ed. 60", "CONF_AM_60", "2026-11-12T03:00:00Z");
    asm = await evento("ASM ed. 235", "ASM_AM_235", "2026-11-20T03:00:00Z");
    cancelado = await evento("ASM cancelado", "ASM_AM_236", "2026-11-25T03:00:00Z", "CANCELADO");
  }, 60_000);

  afterAll(async () => {
    await teste.banco?.encerrar();
  });

  it("Nova enquete: eventos do período sem os cancelados; abrir cria a enquete com os eventos", async () => {
    const nova = await carregarNovaEnquete({ de: "2026-11-01", ate: "2026-11-30" }, agora);
    expect(nova.eventos.map((item) => item.codigo)).toEqual(["CONF_AM_60", "ASM_AM_235"]);
    expect(nova.tituloSugerido).toBe("Eventos de 01/11 a 30/11");
    expect(nova.eventos.map((item) => item.id)).not.toContain(cancelado);

    const enqueteId = await abrirEnquete({ titulo: "Novembro", fechaEm: new Date("2026-11-08T02:59:00Z"), eventoIds: [confronto, asm] }, ator(), agora);
    const lista = await listarEnquetes(null, agora);
    expect(lista.enquetes).toEqual([expect.objectContaining({ id: enqueteId, situacao: "ABERTA", eventos: 2, responderam: 0 })]);
    expect(lista.totalDeStaff).toBe(2);
    expect((await um(`select criado_por from eventos.enquete where id = $1`, [enqueteId])).criado_por).toBe(usuarioId);

    await expect(abrirEnquete({ titulo: "Passado", fechaEm: new Date("2026-10-01T00:00:00Z"), eventoIds: [asm] }, ator(), agora)).rejects.toEqual(
      new RegraDeNegocioError("Escolha uma data a partir de hoje."),
    );
  });

  it("Registrar resposta em nome da pessoa: grava registrado_por, registro_acao e aparece na matriz com o selo", async () => {
    const enqueteId = await abrirEnquete({ titulo: "Registro", fechaEm: new Date("2026-11-08T02:59:00Z"), eventoIds: [confronto, asm] }, ator(), agora);

    const resultado = await registrarDisponibilidade(
      {
        enqueteId,
        pessoaId: ana,
        respostas: [
          { eventoId: confronto, resposta: "PODE" },
          { eventoId: asm, resposta: "NAO_PODE" },
        ],
      },
      ator(),
      agora,
    );
    expect(resultado).toEqual({ nome: "Ana Teste", gravadas: 2, apagadas: 0, foraDoPrazo: false });

    const gravadas = await teste.banco!.sql(
      `select evento_id, disponivel, registrado_por, enquete_id from eventos.disponibilidade where pessoa_id = $1 order by disponivel desc`,
      [ana],
    );
    expect(gravadas).toEqual([
      { evento_id: confronto, disponivel: true, registrado_por: usuarioId, enquete_id: enqueteId },
      { evento_id: asm, disponivel: false, registrado_por: usuarioId, enquete_id: enqueteId },
    ]);
    const registros = await teste.banco!.sql(
      `select acao, status_de, status_para, em_nome_de_pessoa_id, usuario_id from eventos.registro_acao where entidade = 'DISPONIBILIDADE' and entidade_id = $1 order by status_para`,
      [enqueteId],
    );
    expect(registros).toEqual([
      { acao: "RESPOSTA_REGISTRADA", status_de: "SEM_RESPOSTA", status_para: "NAO_PODE", em_nome_de_pessoa_id: ana, usuario_id: usuarioId },
      { acao: "RESPOSTA_REGISTRADA", status_de: "SEM_RESPOSTA", status_para: "PODE", em_nome_de_pessoa_id: ana, usuario_id: usuarioId },
    ]);

    const carregada = (await carregarEnquete(enqueteId, {}, agora))!;
    // Pai / mãe é cargo do evento, não função da pessoa: não entra no filtro por função.
    expect(carregada.opcoes.funcoes.map((funcao) => funcao.codigo)).not.toContain("PAI_MAE");
    expect(carregada.opcoes.funcoes.map((funcao) => funcao.codigo)).toContain("STAFF");
    expect(carregada.responderam).toBe(1);
    expect(carregada.totalDeStaff).toBe(2);
    expect(carregada.linhas.map((linha) => [linha.pessoa.nome, linha.pessoa.poloCodigo, linha.respostas[confronto], linha.registradoPeloTimeEm !== null])).toEqual([
      ["Ana Teste", "AM", "PODE", true],
      ["Bruno Teste", null, "SEM_RESPOSTA", false],
    ]);
    expect(carregada.totais).toEqual([
      { eventoId: confronto, podem: 1, naoPodem: 0, semResposta: 1 },
      { eventoId: asm, podem: 0, naoPodem: 1, semResposta: 1 },
    ]);
    expect(carregada.convite).toContain("• CONF_AM_60 · Confronto ed. 60 · 12/11 a 13/11");
    expect((await carregarEnquete(enqueteId, { respostas: "sem-resposta" }, agora))!.linhas.map((linha) => linha.pessoa.nome)).toEqual(["Bruno Teste"]);
    expect((await carregarEnquete(enqueteId, { respostas: "podem" }, agora))!.linhas.map((linha) => linha.pessoa.nome)).toEqual(["Ana Teste"]);
    expect(carregada.podem).toBe(1);

    // Mesma resposta não grava de novo; "Sem resposta" apaga.
    const segunda = await registrarDisponibilidade(
      {
        enqueteId,
        pessoaId: ana,
        respostas: [
          { eventoId: confronto, resposta: "PODE" },
          { eventoId: asm, resposta: "SEM_RESPOSTA" },
        ],
      },
      ator(),
      agora,
    );
    expect(segunda).toMatchObject({ gravadas: 0, apagadas: 1 });
    expect(await teste.banco!.sql(`select evento_id from eventos.disponibilidade where pessoa_id = $1`, [ana])).toEqual([{ evento_id: confronto }]);
  });

  it("recusa pessoa fora do staff ativo, evento fora da enquete e enquete inexistente", async () => {
    const enqueteId = await abrirEnquete({ titulo: "Recusas", fechaEm: new Date("2026-11-08T02:59:00Z"), eventoIds: [confronto] }, ator(), agora);
    await expect(
      registrarDisponibilidade({ enqueteId, pessoaId: inativa, respostas: [{ eventoId: confronto, resposta: "PODE" }] }, ator(), agora),
    ).rejects.toEqual(new RegraDeNegocioError("Esta pessoa não está no staff ativo."));
    await expect(
      registrarDisponibilidade({ enqueteId, pessoaId: bruno, respostas: [{ eventoId: asm, resposta: "PODE" }] }, ator(), agora),
    ).rejects.toEqual(new RegraDeNegocioError("Algum evento não faz parte desta enquete. Recarregue a página."));
    await expect(
      registrarDisponibilidade(
        { enqueteId: "7e570000-0000-7000-8000-00000000ffff", pessoaId: bruno, respostas: [{ eventoId: asm, resposta: "PODE" }] },
        ator(),
        agora,
      ),
    ).rejects.toEqual(new RegraDeNegocioError("Enquete não encontrada."));
    expect(await carregarEnquete("nao-e-uuid", {}, agora)).toBeNull();
  });

  it("encerrar, registrar fora do prazo e reabrir", async () => {
    const enqueteId = await abrirEnquete({ titulo: "Encerrar", fechaEm: new Date("2026-11-08T02:59:00Z"), eventoIds: [asm] }, ator(), agora);
    await encerrarEnquete({ enqueteId }, ator(), agora);
    expect((await carregarEnquete(enqueteId, {}, agora))!.situacao).toBe("ENCERRADA");
    await expect(encerrarEnquete({ enqueteId }, ator(), agora)).rejects.toEqual(new RegraDeNegocioError("A enquete já estava encerrada."));

    const depois = new Date(agora.getTime() + 60_000);
    const registro = await registrarDisponibilidade({ enqueteId, pessoaId: bruno, respostas: [{ eventoId: asm, resposta: "PODE" }] }, ator(), depois);
    expect(registro.foraDoPrazo).toBe(true);
    expect((await um(`select dados from eventos.registro_acao where entidade_id = $1 and em_nome_de_pessoa_id = $2`, [enqueteId, bruno])).dados).toEqual({
      foraDoPrazo: true,
    });

    await alterarEnquete({ enqueteId, fechaEm: new Date("2026-11-10T02:59:00Z") }, ator(), depois);
    expect((await carregarEnquete(enqueteId, {}, depois))!.situacao).toBe("ABERTA");
  });

  it("resumoParaInicio: só as abertas que fecham em até 3 dias", async () => {
    const fechaLogo = await abrirEnquete({ titulo: "Fecha logo", fechaEm: new Date("2026-11-03T15:00:00Z"), eventoIds: [asm] }, ator(), agora);
    await abrirEnquete({ titulo: "Fecha depois", fechaEm: new Date("2026-11-05T15:00:00Z"), eventoIds: [asm] }, ator(), agora);

    const [item] = await resumoParaInicio(agora);
    expect(item).toEqual({
      chave: "disponibilidade.enquetes-fechando",
      titulo: "Enquetes que fecham em até 3 dias",
      quantidade: 1,
      href: "/disponibilidade?situacao=abertas",
      exemplos: [{ rotulo: "Fecha logo", detalhe: "Fecha em 03/11 às 12:00", href: `/disponibilidade/${fechaLogo}` }],
      // A linha da fila do Painel de controle: vence no dia em que a enquete fecha.
      fila: [
        {
          chave: "enquetes-fechando-2026-11-03",
          titulo: "Enquete “Fecha logo” fecha em 03/11",
          detalhe: "Fecha em 03/11 às 12:00",
          href: `/disponibilidade/${fechaLogo}`,
          acao: "Ver respostas",
          vence: "2026-11-03",
          etiqueta: "Fecha às 12:00",
          quantidade: 1,
        },
      ],
    });
  });

  it("a própria pessoa responde pelo link: grava sem registrado_por, marca o registro e pode alterar até fechar", async () => {
    const ipr = await evento("IPR ed. 90", "IPR_AM_90", "2026-12-05T03:00:00Z");
    const trainer = await evento("Trainer ed. 30", "TRN_AM_30", "2026-12-12T03:00:00Z");
    const enqueteId = await abrirEnquete({ titulo: "Dezembro", fechaEm: new Date("2026-11-20T02:59:00Z"), eventoIds: [ipr, trainer] }, ator(), agora);
    const { id: usuarioDaAna } = await um(`insert into core.usuario (email) values ('ana@exemplo.test') returning id`);
    const daAna = { usuarioId: usuarioDaAna!, pessoaId: ana, origem: "LOCAL" as const };

    const antes = (await carregarEnqueteParaResponder(enqueteId, ana, agora))!;
    expect(antes.respondeu).toBe(false);
    expect(antes.eventos.map((item) => [item.codigo, item.resposta])).toEqual([
      ["IPR_AM_90", "SEM_RESPOSTA"],
      ["TRN_AM_30", "SEM_RESPOSTA"],
    ]);

    expect(await responderEnquete({ enqueteId, eventoIds: [ipr] }, daAna, agora)).toEqual({ podem: 1, total: 2, mudou: true });
    const gravadas = (await teste.banco!.sql(
      `select e.codigo, d.disponivel, d.registrado_por from eventos.disponibilidade d join eventos.evento e on e.id = d.evento_id where d.enquete_id = $1 and d.pessoa_id = $2 order by e.codigo`,
      [enqueteId, ana],
    )) as Record<string, unknown>[];
    expect(gravadas).toEqual([
      { codigo: "IPR_AM_90", disponivel: true, registrado_por: null },
      { codigo: "TRN_AM_30", disponivel: false, registrado_por: null },
    ]);
    const registros = (await teste.banco!.sql(`select acao, usuario_id, dados from eventos.registro_acao where entidade_id = $1 and em_nome_de_pessoa_id = $2`, [enqueteId, ana])) as Record<string, unknown>[];
    expect(registros).toHaveLength(2);
    expect(registros.every((registro) => registro.acao === "RESPOSTA_REGISTRADA" && registro.usuario_id === usuarioDaAna)).toBe(true);
    expect(registros[0]!.dados).toEqual({ foraDoPrazo: false, propria: true });

    // Na tela do time, a resposta aparece sem o selo de "registrada pelo time".
    const doTime = (await carregarEnquete(enqueteId, {}, agora))!;
    expect(doTime.responderam).toBe(1);
    expect(doTime.respostasPorPessoa[ana]).toEqual({ [ipr]: "PODE", [trainer]: "NAO_PODE" });

    // Volta ao link e troca a resposta.
    expect(await responderEnquete({ enqueteId, eventoIds: [trainer] }, daAna, agora)).toEqual({ podem: 1, total: 2, mudou: true });
    const depois = (await carregarEnqueteParaResponder(enqueteId, ana, agora))!;
    expect(depois.respondeu).toBe(true);
    expect(depois.eventos.map((item) => item.resposta)).toEqual(["NAO_PODE", "PODE"]);
    expect(await responderEnquete({ enqueteId, eventoIds: [trainer] }, daAna, agora)).toEqual({ podem: 1, total: 2, mudou: false });

    await expect(responderEnquete({ enqueteId, eventoIds: [asm] }, daAna, agora)).rejects.toEqual(
      new RegraDeNegocioError("Algum evento não faz parte desta enquete. Recarregue a página."),
    );
    await expect(responderEnquete({ enqueteId, eventoIds: [ipr] }, { ...daAna, pessoaId: inativa }, agora)).rejects.toEqual(new RegraDeNegocioError("Seu usuário não está no staff ativo."));

    // Depois do prazo, só o time registra.
    const fechada = new Date("2026-11-21T00:00:00Z");
    await expect(responderEnquete({ enqueteId, eventoIds: [ipr] }, daAna, fechada)).rejects.toEqual(
      new RegraDeNegocioError("Esta enquete já encerrou. Fale com o time de eventos para registrar a sua resposta."),
    );
    expect((await carregarEnqueteParaResponder(enqueteId, ana, fechada))!.situacao).toBe("ENCERRADA");
    expect(await carregarEnqueteParaResponder("nao-e-uuid", ana, agora)).toBeNull();
  });

  it("evento cancelado some da enquete e do link; a resposta antiga fica e uma nova é recusada", async () => {
    const vivo = await evento("ASM que fica", "ASM_AM_240", "2026-12-01T03:00:00Z");
    const vaiCair = await evento("ASM que cai", "ASM_AM_241", "2026-12-08T03:00:00Z");
    const enqueteId = await abrirEnquete({ titulo: "Com cancelado", fechaEm: new Date("2026-11-20T02:59:00Z"), eventoIds: [vivo, vaiCair] }, ator(), agora);
    const { id: usuarioDaAna } = await um(`insert into core.usuario (email) values ('ana-cancelado@exemplo.test') returning id`);
    const daAna = { usuarioId: usuarioDaAna!, pessoaId: ana, origem: "LOCAL" as const };
    const recusa = new RegraDeNegocioError(MENSAGEM_DE_EVENTO_CANCELADO);

    expect(await responderEnquete({ enqueteId, eventoIds: [vivo, vaiCair] }, daAna, agora)).toEqual({ podem: 2, total: 2, mudou: true });
    await teste.banco!.sql(`update eventos.evento set status = 'CANCELADO' where id = $1`, [vaiCair]);

    expect((await carregarEnqueteParaResponder(enqueteId, ana, agora))!.eventos.map((item) => item.codigo)).toEqual(["ASM_AM_240"]);
    const doTime = (await carregarEnquete(enqueteId, {}, agora))!;
    expect(doTime.eventos.map((item) => item.codigo)).toEqual(["ASM_AM_240"]);
    expect((await listarEnquetes(null, agora)).enquetes.find((item) => item.id === enqueteId)?.eventos).toBe(doTime.eventos.length);
    expect(doTime.convite).not.toContain("ASM_AM_241");
    expect(doTime.respostasPorPessoa[ana]).toEqual({ [vivo]: "PODE" });

    expect(await teste.banco!.sql(`select disponivel from eventos.disponibilidade where pessoa_id = $1 and evento_id = $2`, [ana, vaiCair])).toEqual([{ disponivel: true }]);
    expect(await um(`select count(*)::int as n from eventos.registro_acao where entidade = 'DISPONIBILIDADE' and evento_id = $1`, [vaiCair])).toEqual({ n: 1 });

    await expect(responderEnquete({ enqueteId, eventoIds: [vaiCair] }, daAna, agora)).rejects.toEqual(recusa);
    await expect(responderEnquete({ enqueteId, eventoIds: [vivo, vaiCair] }, daAna, agora)).rejects.toEqual(recusa);
    expect(await responderEnquete({ enqueteId, eventoIds: [vivo] }, daAna, agora)).toEqual({ podem: 1, total: 1, mudou: false });

    const gravadas = (await teste.banco!.sql(`select evento_id, disponivel from eventos.disponibilidade where pessoa_id = $1 and evento_id in ($2, $3)`, [ana, vivo, vaiCair])) as {
      evento_id: string;
      disponivel: boolean;
    }[];
    expect(gravadas).toHaveLength(2);
    expect(gravadas).toEqual(expect.arrayContaining([
      { evento_id: vivo, disponivel: true },
      { evento_id: vaiCair, disponivel: true },
    ]));

    await expect(registrarDisponibilidade({ enqueteId, pessoaId: ana, respostas: [{ eventoId: vaiCair, resposta: "SEM_RESPOSTA" }] }, ator(), agora)).rejects.toEqual(recusa);
    expect(await teste.banco!.sql(`select disponivel from eventos.disponibilidade where pessoa_id = $1 and evento_id = $2`, [ana, vaiCair])).toEqual([{ disponivel: true }]);
    expect(await um(`select count(*)::int as n from eventos.registro_acao where evento_id = $1 and acao = 'RESPOSTA_REMOVIDA'`, [vaiCair])).toEqual({ n: 0 });
  });

  it("a lista conta os mesmos eventos da matriz: sem o cancelado, com o concluído", async () => {
    const vivo = await evento("ASM na lista", "ASM_AM_242", "2026-12-01T03:00:00Z");
    const caiu = await evento("ASM fora da lista", "ASM_AM_243", "2026-12-08T03:00:00Z", "CANCELADO");
    const feito = await evento("ASM concluído", "ASM_AM_244", "2026-12-15T03:00:00Z", "CONCLUIDO");
    const enqueteId = await abrirEnquete({ titulo: "Contagem", fechaEm: new Date("2026-11-20T02:59:00Z"), eventoIds: [vivo, caiu, feito] }, ator(), agora);

    const naMatriz = (await carregarEnquete(enqueteId, {}, agora))!;
    expect(naMatriz.eventos.map((item) => item.codigo)).toEqual(["ASM_AM_242", "ASM_AM_244"]);
    expect((await listarEnquetes(null, agora)).enquetes.find((item) => item.id === enqueteId)?.eventos).toBe(naMatriz.eventos.length);
  });

  it("quem só respondeu o cancelado sai do X de Y da lista e da ficha", async () => {
    const vivo = await evento("ASM que conta", "ASM_AM_245", "2026-12-01T03:00:00Z");
    const caiu = await evento("ASM que sai da conta", "ASM_AM_246", "2026-12-08T03:00:00Z");
    const enqueteId = await abrirEnquete({ titulo: "Conta de respostas", fechaEm: new Date("2026-11-20T02:59:00Z"), eventoIds: [vivo, caiu] }, ator(), agora);
    await registrarDisponibilidade({ enqueteId, pessoaId: bruno, respostas: [{ eventoId: caiu, resposta: "PODE" }] }, ator(), agora);

    const antes = (await listarEnquetes(null, agora)).enquetes.find((item) => item.id === enqueteId);
    expect(antes).toMatchObject({ eventos: 2, responderam: 1 });

    await teste.banco!.sql(`update eventos.evento set status = 'CANCELADO' where id = $1`, [caiu]);

    const depois = (await listarEnquetes(null, agora)).enquetes.find((item) => item.id === enqueteId);
    const ficha = (await carregarEnquete(enqueteId, {}, agora))!;
    expect(depois).toMatchObject({ eventos: 1, responderam: 0 });
    expect(ficha.eventos.map((item) => item.codigo)).toEqual(["ASM_AM_245"]);
    expect(ficha.responderam).toBe(0);
    expect(await teste.banco!.sql(`select disponivel from eventos.disponibilidade where pessoa_id = $1 and evento_id = $2`, [bruno, caiu])).toEqual([{ disponivel: true }]);
  });
});
