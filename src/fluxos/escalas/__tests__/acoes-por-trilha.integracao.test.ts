import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { ConflitoDeVersaoError, RegraDeNegocioError } from "@/fluxos/_base";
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
  };
});

// Evento em 10/04/2027: com voo libera em 31/12, envia até 05/01 e aprova até 10/01; sem voo, 01/03, 04/03 e 06/03.
describe.skipIf(!TEST_DATABASE_URL)("enviar, aprovar, não aprovar e reabrir por trilha", () => {
  let banco: BancoDeTeste;
  let quemMonta: string;
  let lider: string;
  let eventoId: string;
  let escalaId: string;
  let tipoSemRegra: string;
  let funcaoStaff: string;
  const convocacoes: Record<string, string> = {};
  const pessoas: Record<string, string> = {};

  const em = (data: string, usuarioId = quemMonta) => ({ ator: { usuarioId, pessoaId: null, origem: "LOCAL" as const }, agora: new Date(`${data}T15:00:00Z`) });
  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const trilhas = async (id = eventoId) =>
    Object.fromEntries(((await banco.sql(`select tipo, status from eventos.trilha_escala where evento_id = $1`, [id])) as { tipo: string; status: string }[]).map((linha) => [linha.tipo, linha.status]));
  const doEvento = (id = eventoId) => um(`select status_escala, aprovado_por, aprovado_em from eventos.evento where id = $1`, [id]) as Promise<{ status_escala: string; aprovado_por: string | null; aprovado_em: Date | null }>;
  const ultimoDaEscala = () =>
    um(`select acao, status_de, status_para, comentario, dados->'trilhas' as trilhas from eventos.registro_acao where entidade = 'ESCALA_DO_EVENTO' and entidade_id = $1 order by criado_em desc, id desc limit 1`, [eventoId]);
  const registrosDeTrilha = async () => ((await um(`select count(*)::int as linhas from eventos.registro_acao where entidade = 'TRILHA_ESCALA' and evento_id = $1`, [eventoId])).linhas as number);

  async function novoEvento(nome: string, tipo = tipoSemRegra): Promise<string> {
    return (await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id) values ($1, $2, '2027-04-10T12:00:00Z', '2027-04-12T21:00:00Z', 'PLANEJADO', $3) returning id`,
      [nome, nome.toUpperCase().replace(/ /g, "_"), tipo],
    )).id as string;
  }

  async function novaPessoa(nome: string): Promise<string> {
    const id = (await um(`insert into core.pessoa (nome_completo) values ($1) returning id`, [nome])).id as string;
    await banco.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [id]);
    pessoas[nome] = id;
    return id;
  }

  /** O voo de quem vai de avião precisa estar preenchido para a trilha com voo ser enviada (docs/07 §4.11). */
  const preverVoo = (pessoaId: string, data: string, noEvento = eventoId) =>
    salvarVooPrevisto({ eventoId: noEvento, pessoaId, origemCidade: "Manaus (AM)", destinoCidade: "Porto Alegre (RS)", dataIda: "2027-04-09", dataVolta: "2027-04-12" }, em(data).ator, em(data).agora);

  async function escalar(nome: string, { deAviao = false, deslocamento = null as "CARONA" | null, data = "2026-12-31" } = {}): Promise<string> {
    const pessoaId = pessoas[nome] ?? (await novaPessoa(nome));
    const { convocacaoId } = await escalas.porNaVaga({ eventoId, escalaId, pessoaId, deAviao }, em(data));
    if (deAviao) await preverVoo(pessoaId, data);
    if (deslocamento) await escalas.atualizarConvocacao({ eventoId, convocacaoId, mudanca: { campo: "deslocamento", deslocamento } }, em(data));
    convocacoes[nome] = convocacaoId;
    return convocacaoId;
  }

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    estado.banco = banco;
    quemMonta = (await um(`insert into core.usuario (email, nome_usuario) values ('time@exemplo.test', 'Quem monta') returning id`)).id as string;
    lider = (await um(`insert into core.usuario (email, nome_usuario) values ('lider@exemplo.test', 'Líder') returning id`)).id as string;
    tipoSemRegra = (await um(`select id from eventos.tipo_evento where sigla = 'IPR' and regra_vagas = '{}'::jsonb`)).id as string;
    eventoId = await novoEvento("Imersao por trilha");
    funcaoStaff = (await escalas.carregarMontagem(eventoId))!.funcoes.find((funcao) => funcao.codigo === "STAFF")!.id;
    escalaId = (await escalas.adicionarVagaManual({ eventoId, funcaoId: funcaoStaff, quantidade: 6 }, em("2026-12-01"))).escalaId;
    await escalar("Vera Voa", { deAviao: true });
    await escalar("Caio Carona", { deslocamento: "CARONA" });
    await escalar("Nina Sem Deslocamento");
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("quem entra como 'de avião' já fica marcado como Avião; os demais entram sem deslocamento", async () => {
    const linhas = (await banco.sql(
      `select p.nome_completo as nome, c.deslocamento from eventos.convocacao c join core.pessoa p on p.id = c.pessoa_id where c.escala_id = $1 order by p.nome_completo`,
      [escalaId],
    )) as { nome: string; deslocamento: string | null }[];
    expect(linhas).toEqual([
      { nome: "Caio Carona", deslocamento: "CARONA" },
      { nome: "Nina Sem Deslocamento", deslocamento: null },
      { nome: "Vera Voa", deslocamento: "VOO" },
    ]);
  });

  it("enviar só a trilha com voo: a sem voo continua em montagem e a escala do evento fica com a líder", async () => {
    await expect(escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "DEVOLVIDA" }, em("2027-01-04"))).rejects.toBeInstanceOf(ConflitoDeVersaoError);
    await expect(escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-04"))).resolves.toMatchObject({ pessoas: 1, semClassificacao: 0 });
    expect(await trilhas()).toEqual({ COM_VOO: "AGUARDANDO_APROVACAO" });
    expect((await doEvento()).status_escala).toBe("AGUARDANDO_APROVACAO");
    expect(await ultimoDaEscala()).toEqual({ acao: "ENVIADA_APROVACAO", status_de: "RASCUNHO", status_para: "AGUARDANDO_APROVACAO", comentario: null, trilhas: ["COM_VOO"] });
    expect(await registrosDeTrilha()).toBe(1);
    await expect(escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-04"))).rejects.toBeInstanceOf(ConflitoDeVersaoError);
  });

  it("fila da líder: um cartão por trilha enviada, com o prazo dela e quem está na trilha", async () => {
    const fila = await escalas.carregarAprovacaoPorTrilha(new Date("2027-01-06T15:00:00Z"));
    expect(fila.paraAprovar).toEqual([
      expect.objectContaining({
        eventoId,
        codigo: "IMERSAO_POR_TRILHA",
        tipo: "COM_VOO",
        enviadaPor: "Quem monta",
        envio: { noPrazo: true, diasDeAtraso: 0 },
        aprovacao: { prazo: "2027-01-10", dias: 4, situacao: "NO_PRAZO" },
        prazoDeEnvio: "2027-01-05",
        pessoas: 1,
        porFuncao: [{ funcao: "Staff", pessoas: 1 }],
        semClassificacao: 0,
      }),
    ]);
    expect(fila.numeros).toEqual({ aguardando: 1, atrasadas: 0, vencendo: 0 });
    // A sem voo ainda nem liberou: não é pendência de ninguém.
    expect(fila.naoEnviadas).toEqual([]);
    // Depois do prazo, a mesma trilha aparece atrasada.
    const depois = await escalas.carregarAprovacaoPorTrilha(new Date("2027-01-12T15:00:00Z"));
    expect(depois.paraAprovar[0]!.aprovacao).toEqual({ prazo: "2027-01-10", dias: -2, situacao: "ATRASADO" });
    expect(depois.numeros).toEqual({ aguardando: 1, atrasadas: 1, vencendo: 0 });
  });

  it("equipe por trilha: cada pessoa no bloco do seu deslocamento, com a cidade do cadastro e o pedido de voo", async () => {
    await banco.sql(`update eventos.pessoa_evento set cidade = 'Manaus', uf = 'AM' where pessoa_id = $1`, [pessoas["Vera Voa"]]);
    await banco.sql(`insert into eventos.pedido_sdc (tipo, evento_id, pessoa_id) values ('VOO', $1, $2)`, [eventoId, pessoas["Vera Voa"]]);
    const montagem = (await escalas.carregarMontagem(eventoId))!;
    const equipe = escalas.equipePorTrilha(montagem.linhas, (linha) => linha.nomeDaFuncao);
    expect(equipe.comVoo).toEqual([expect.objectContaining({ titulo: "Staff", abertas: 3 })]);
    expect(equipe.comVoo[0]!.pessoas.map(({ nome, cidade, voo }) => ({ nome, cidade, situacao: voo?.situacao ?? null }))).toEqual([{ nome: "Vera Voa", cidade: "Manaus (AM)", situacao: "PEDIDO" }]);
    expect(equipe.semVoo[0]!.pessoas.map((pessoa) => pessoa.nome).sort()).toEqual(["Caio Carona", "Nina Sem Deslocamento"]);
    expect(equipe.semVoo[0]!.pessoas.every((pessoa) => pessoa.voo === null)).toBe(true);
    expect(equipe.sairam).toEqual([]);
  });

  it("com a trilha com voo na mão da líder: quem é dela fica travado; a sem voo e as vagas continuam editáveis", async () => {
    const comALider = /trilha com voo está com a líder/;
    await expect(escalas.tirarDaVaga({ eventoId, convocacaoId: convocacoes["Vera Voa"]! }, em("2027-01-05"))).rejects.toThrow(comALider);
    await expect(escalas.atualizarConvocacao({ eventoId, convocacaoId: convocacoes["Vera Voa"]!, mudanca: { campo: "hotel", precisaHotel: true } }, em("2027-01-05"))).rejects.toThrow(comALider);
    await expect(escalas.porNaVaga({ eventoId, escalaId, pessoaId: await novaPessoa("Outra De Aviao"), deAviao: true }, em("2027-01-05"))).rejects.toThrow(comALider);
    // Passar o Caio para Avião o levaria para a trilha que está com a líder.
    await expect(escalas.atualizarConvocacao({ eventoId, convocacaoId: convocacoes["Caio Carona"]!, mudanca: { campo: "deslocamento", deslocamento: "VOO" } }, em("2027-01-05"))).rejects.toThrow(comALider);

    await escalas.atualizarConvocacao({ eventoId, convocacaoId: convocacoes["Caio Carona"]!, mudanca: { campo: "hotel", precisaHotel: true } }, em("2027-01-05"));
    await escalar("Lia Local", { data: "2027-01-05" });
    await escalas.alterarVagas({ eventoId, escalaId, quantidade: 7 }, em("2027-01-05"));
    await escalas.confirmarVagas({ eventoId, linhas: [{ escalaId, quantidade: 7 }] }, em("2027-01-05"));
    expect((await doEvento()).status_escala).toBe("AGUARDANDO_APROVACAO");
  });

  it("aprovar a trilha com voo: ela fica aprovada, mas a escala do evento só fica aprovada com a sem voo também", async () => {
    await expect(escalas.aprovarTrilha({ eventoId, tipo: "SEM_VOO" }, em("2027-01-07", lider))).rejects.toThrow(/trilha sem voo não está aguardando aprovação/);
    await escalas.aprovarTrilha({ eventoId, tipo: "COM_VOO" }, em("2027-01-07", lider));
    expect(await trilhas()).toEqual({ COM_VOO: "APROVADA" });
    expect(await doEvento()).toMatchObject({ status_escala: "RASCUNHO", aprovado_por: null, aprovado_em: null });
    expect(await um(`select aprovada_por, enviada_por from eventos.trilha_escala where evento_id = $1 and tipo = 'COM_VOO'`, [eventoId])).toEqual({ aprovada_por: lider, enviada_por: quemMonta });
  });

  it("trilha aprovada: tirar alguém ou trocar de trilha pede reabrir; hotel e montagem continuam livres", async () => {
    const reabra = /Reabra a trilha com voo/;
    await expect(escalas.tirarDaVaga({ eventoId, convocacaoId: convocacoes["Vera Voa"]! }, em("2027-01-08"))).rejects.toThrow(reabra);
    await expect(escalas.atualizarConvocacao({ eventoId, convocacaoId: convocacoes["Vera Voa"]!, mudanca: { campo: "deslocamento", deslocamento: "ONIBUS" } }, em("2027-01-08"))).rejects.toThrow(reabra);
    await expect(escalas.atualizarConvocacao({ eventoId, convocacaoId: convocacoes["Caio Carona"]!, mudanca: { campo: "deslocamento", deslocamento: "VOO" } }, em("2027-01-08"))).rejects.toThrow(reabra);
    await expect(escalas.porNaVaga({ eventoId, escalaId, pessoaId: pessoas["Outra De Aviao"]!, deAviao: true }, em("2027-01-08"))).rejects.toThrow(reabra);
    // Dado de logística de quem já está aprovado continua podendo mudar, como antes.
    await escalas.atualizarConvocacao({ eventoId, convocacaoId: convocacoes["Vera Voa"]!, mudanca: { campo: "hotel", precisaHotel: true } }, em("2027-01-08"));
    // Dentro da trilha sem voo, trocar o meio de transporte não muda ninguém de trilha.
    await escalas.atualizarConvocacao({ eventoId, convocacaoId: convocacoes["Caio Carona"]!, mudanca: { campo: "deslocamento", deslocamento: "ONIBUS" } }, em("2027-01-08"));
    expect(await trilhas()).toEqual({ COM_VOO: "APROVADA" });
  });

  it("fila da líder: trilha liberada, com gente e ainda não enviada aparece quando o envio está vencendo", async () => {
    const antes = await escalas.carregarAprovacaoPorTrilha(new Date("2027-03-01T15:00:00Z"));
    expect(antes.naoEnviadas).toEqual([]);
    const noPrazoFinal = await escalas.carregarAprovacaoPorTrilha(new Date("2027-03-04T15:00:00Z"));
    expect(noPrazoFinal.paraAprovar).toEqual([]);
    expect(noPrazoFinal.naoEnviadas).toEqual([
      { eventoId, codigo: "IMERSAO_POR_TRILHA", nome: "Imersao por trilha", tipo: "SEM_VOO", envio: { prazo: "2027-03-04", dias: 0, situacao: "ATENCAO" }, prazoDeAprovacao: "2027-03-06" },
    ]);
  });

  it("não aprovar pede o motivo, volta só aquela trilha e não mexe na outra", async () => {
    await expect(escalas.enviarTrilha({ eventoId, tipo: "SEM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-03-03"))).resolves.toMatchObject({ pessoas: 3, semClassificacao: 2 });
    expect(await trilhas()).toEqual({ COM_VOO: "APROVADA", SEM_VOO: "AGUARDANDO_APROVACAO" });
    expect((await doEvento()).status_escala).toBe("AGUARDANDO_APROVACAO");

    await expect(escalas.devolverTrilha({ eventoId, tipo: "SEM_VOO", motivo: "   " }, em("2027-03-04", lider))).rejects.toBeInstanceOf(RegraDeNegocioError);
    await escalas.devolverTrilha({ eventoId, tipo: "SEM_VOO", motivo: "Faltam dois nomes." }, em("2027-03-04", lider));
    expect(await trilhas()).toEqual({ COM_VOO: "APROVADA", SEM_VOO: "DEVOLVIDA" });
    expect(await doEvento()).toMatchObject({ status_escala: "DEVOLVIDA", aprovado_em: null });
    expect(await ultimoDaEscala()).toEqual({ acao: "DEVOLVIDA", status_de: "AGUARDANDO_APROVACAO", status_para: "DEVOLVIDA", comentario: "Faltam dois nomes.", trilhas: ["SEM_VOO"] });
    expect(
      await um(
        `select r.comentario, r.dados from eventos.registro_acao r join eventos.trilha_escala t on t.id = r.entidade_id
          where r.entidade = 'TRILHA_ESCALA' and t.evento_id = $1 and t.tipo = 'SEM_VOO' order by r.criado_em desc, r.id desc limit 1`,
        [eventoId],
      ),
    ).toEqual({ comentario: "Faltam dois nomes.", dados: { tipo: "SEM_VOO" } });
  });

  it("com as duas trilhas aprovadas a escala do evento fica aprovada, com quem aprovou por último", async () => {
    await escalas.enviarTrilha({ eventoId, tipo: "SEM_VOO", statusEsperado: "DEVOLVIDA" }, em("2027-03-05"));
    await escalas.aprovarTrilha({ eventoId, tipo: "SEM_VOO" }, em("2027-03-06", lider));
    expect(await trilhas()).toEqual({ COM_VOO: "APROVADA", SEM_VOO: "APROVADA" });
    const evento = await doEvento();
    expect(evento).toMatchObject({ status_escala: "APROVADA", aprovado_por: lider });
    expect(evento.aprovado_em?.toISOString()).toBe("2027-03-06T15:00:00.000Z");

    const antes = await registrosDeTrilha();
    await expect(escalas.aprovarTrilha({ eventoId, tipo: "SEM_VOO" }, em("2027-03-06", lider))).rejects.toBeInstanceOf(RegraDeNegocioError);
    expect(await registrosDeTrilha()).toBe(antes);
    // Tudo travado: nem as vagas mudam.
    await expect(escalas.alterarVagas({ eventoId, escalaId, quantidade: 8 }, em("2027-03-07"))).rejects.toThrow(/Reabra a escala/);
  });

  it("reabrir uma trilha volta só ela para a montagem e tira a aprovação da escala do evento", async () => {
    await expect(escalas.reabrirTrilha({ eventoId, tipo: "COM_VOO", motivo: "Trocar a Vera" }, em("2027-03-08", lider))).resolves.toBeDefined();
    expect(await trilhas()).toEqual({ COM_VOO: "EM_MONTAGEM", SEM_VOO: "APROVADA" });
    expect(await doEvento()).toMatchObject({ status_escala: "RASCUNHO", aprovado_por: null, aprovado_em: null });
    expect(await ultimoDaEscala()).toMatchObject({ acao: "REABERTA", status_de: "APROVADA", status_para: "RASCUNHO", comentario: "Trocar a Vera", trilhas: ["COM_VOO"] });
    await expect(escalas.reabrirTrilha({ eventoId, tipo: "COM_VOO", motivo: "Trocar de novo" }, em("2027-03-08", lider))).rejects.toThrow(/Só dá para reabrir a trilha com voo depois de aprovada/);
    // A sem voo continua aprovada e travada.
    await expect(escalas.tirarDaVaga({ eventoId, convocacaoId: convocacoes["Caio Carona"]! }, em("2027-03-08"))).rejects.toThrow(/Reabra a trilha sem voo/);
  });

  it("sem ninguém de avião a trilha com voo deixa de contar: a escala volta a ficar aprovada, pela aprovação da sem voo", async () => {
    await escalas.tirarDaVaga({ eventoId, convocacaoId: convocacoes["Vera Voa"]! }, em("2027-03-09"));
    const evento = await doEvento();
    expect(evento).toMatchObject({ status_escala: "APROVADA", aprovado_por: lider });
    expect(evento.aprovado_em?.toISOString()).toBe("2027-03-06T15:00:00.000Z");
    expect(await ultimoDaEscala()).toMatchObject({ acao: "STATUS_RECALCULADO", status_de: "RASCUNHO", status_para: "APROVADA" });
    await expect(escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-03-09"))).rejects.toThrow(/Ninguém da escala está marcado como Avião/);
    // A trilha com voo vazia não é pendência da líder: não entra nas "ainda não enviadas".
    expect((await escalas.carregarAprovacaoPorTrilha(new Date("2027-03-09T15:00:00Z"))).naoEnviadas).toEqual([]);
  });

  it("entrar alguém de avião com a escala aprovada: a trilha com voo volta a contar e a escala sai de aprovada", async () => {
    await escalar("Outra De Aviao", { deAviao: true, data: "2027-03-10" });
    expect(await doEvento()).toMatchObject({ status_escala: "RASCUNHO", aprovado_em: null });
    expect(await ultimoDaEscala()).toMatchObject({ acao: "STATUS_RECALCULADO", status_de: "APROVADA", status_para: "RASCUNHO" });
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-03-10"));
    await escalas.aprovarTrilha({ eventoId, tipo: "COM_VOO" }, em("2027-03-11", lider));
    expect((await doEvento()).status_escala).toBe("APROVADA");
  });

  it("a ação 'da escala' num evento com trilhas em estados diferentes só leva as que podem", async () => {
    const outro = await novoEvento("Imersao mista");
    const linha = (await escalas.adicionarVagaManual({ eventoId: outro, funcaoId: funcaoStaff, quantidade: 3 }, em("2026-12-01"))).escalaId;
    await escalas.porNaVaga({ eventoId: outro, escalaId: linha, pessoaId: await novaPessoa("Tito Voa"), deAviao: true }, em("2026-12-31"));
    await preverVoo(pessoas["Tito Voa"]!, "2026-12-31", outro);
    await escalas.porNaVaga({ eventoId: outro, escalaId: linha, pessoaId: await novaPessoa("Lara Local") }, em("2026-12-31"));
    await escalas.enviarTrilha({ eventoId: outro, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-04"));
    await escalas.aprovarTrilha({ eventoId: outro, tipo: "COM_VOO" }, em("2027-01-05", lider));
    expect((await doEvento(outro)).status_escala).toBe("RASCUNHO");

    await escalas.enviarParaAprovacao({ eventoId: outro, statusEsperado: "RASCUNHO" }, em("2027-03-02"));
    expect(await trilhas(outro)).toEqual({ COM_VOO: "APROVADA", SEM_VOO: "AGUARDANDO_APROVACAO" });
    await escalas.aprovarEscala({ eventoId: outro }, em("2027-03-03", lider));
    expect(await trilhas(outro)).toEqual({ COM_VOO: "APROVADA", SEM_VOO: "APROVADA" });
    expect((await doEvento(outro)).status_escala).toBe("APROVADA");
  });

  it("quem volta para a escala não herda o deslocamento antigo", async () => {
    const outro = await novoEvento("Imersao volta");
    const linha = (await escalas.adicionarVagaManual({ eventoId: outro, funcaoId: funcaoStaff, quantidade: 2 }, em("2026-12-01"))).escalaId;
    const pessoaId = await novaPessoa("Rui Volta");
    const { convocacaoId } = await escalas.porNaVaga({ eventoId: outro, escalaId: linha, pessoaId, deAviao: true }, em("2026-12-31"));
    // Recebeu copy: ao sair fica guardado como removido, e a mesma linha é reaproveitada na volta.
    await banco.sql(`update eventos.convocacao set convidada_em = now(), respondida_em = now() where id = $1`, [convocacaoId]);
    await escalas.tirarDaVaga({ eventoId: outro, convocacaoId }, em("2027-01-02"));
    await escalas.porNaVaga({ eventoId: outro, escalaId: linha, pessoaId }, em("2027-01-03"));
    expect(await um(`select status, deslocamento from eventos.convocacao where id = $1`, [convocacaoId])).toEqual({ status: "ACEITA", deslocamento: null });
  });

  it("Masterclass não tem trilha: as ações por trilha são recusadas", async () => {
    const tipoMasterclass = (await um(`select id from eventos.tipo_evento where sigla = 'MC'`)).id as string;
    const masterclass = await novoEvento("Masterclass por trilha", tipoMasterclass);
    await expect(escalas.enviarTrilha({ eventoId: masterclass, tipo: "SEM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-04"))).rejects.toThrow(/Masterclass não tem trilha/);
    await expect(escalas.aprovarTrilha({ eventoId: masterclass, tipo: "SEM_VOO" }, em("2027-01-04", lider))).rejects.toThrow(/Masterclass não tem trilha/);
  });
});
