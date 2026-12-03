import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { RegraDeNegocioError } from "@/fluxos/_base";
import { CHAVES_DOS_MARCOS } from "@/modules/escala";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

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

// Evento em 10/04/2027 (o calendário de exemplo): com voo libera em 31/12, envia até 05/01 e aprova até 10/01;
// sem voo libera em 01/03, envia até 04/03 e aprova até 06/03.
describe.skipIf(!TEST_DATABASE_URL)("trilhas da escala no banco", () => {
  let banco: BancoDeTeste;
  let usuarioId: string;
  let eventoId: string;
  let tipoSemRegra: string;
  let funcaoStaff: string;

  const dia = (data: string) => new Date(`${data}T15:00:00Z`);
  const quem = (data: string) => ({ ator: { usuarioId, pessoaId: null, origem: "LOCAL" as const }, agora: dia(data) });
  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const trilhasNoBanco = (id = eventoId) =>
    banco.sql(`select tipo, status, enviada_por = $2 as enviada, aprovada_em is not null as aprovada from eventos.trilha_escala where evento_id = $1 order by tipo`, [id, usuarioId]);
  const historico = (tipo: string) =>
    banco.sql(
      `select r.acao, r.status_de, r.status_para, r.comentario, r.dados
         from eventos.registro_acao r join eventos.trilha_escala t on t.id = r.entidade_id
        where r.entidade = 'TRILHA_ESCALA' and t.evento_id = $1 and t.tipo = $2 order by r.criado_em, r.id`,
      [eventoId, tipo],
    );
  const situacao = async (data: string, id = eventoId) => (await escalas.carregarTrilhasDoEvento(id, dia(data)))!;
  const resumo = async (data: string, id = eventoId) => (await situacao(data, id)).trilhas.map(({ tipo, estado, pendencia }) => ({ tipo, estado, pendencia }));

  async function novoEvento(nome: string, { tipo = tipoSemRegra, poloId = null as string | null } = {}): Promise<string> {
    return (await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id, polo_id) values ($1, $2, '2027-04-10T12:00:00Z', '2027-04-12T21:00:00Z', 'PLANEJADO', $3, $4) returning id`,
      [nome, nome.toUpperCase().replace(/ /g, "_"), tipo, poloId],
    )).id as string;
  }

  async function escalar(nome: string, deslocamento: "VOO" | "CARONA" | null): Promise<void> {
    const pessoaId = (await um(`insert into core.pessoa (nome_completo) values ($1) returning id`, [nome])).id as string;
    await banco.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [pessoaId]);
    const escalaId = (await um(`select id from eventos.escala where evento_id = $1 and deleted_at is null`, [eventoId])).id as string;
    await escalas.porNaVaga({ eventoId, escalaId, pessoaId }, quem("2026-12-31"));
    if (!deslocamento) return;
    const convocacaoId = (await um(`select id from eventos.convocacao where escala_id = $1 and pessoa_id = $2`, [escalaId, pessoaId])).id as string;
    await escalas.atualizarConvocacao({ eventoId, convocacaoId, mudanca: { campo: "deslocamento", deslocamento } }, quem("2026-12-31"));
  }

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    estado.banco = banco;
    usuarioId = (await um(`insert into core.usuario (email, nome_usuario) values ('time@exemplo.test', 'Usuário de teste') returning id`)).id as string;
    // Tipo sem regra de vagas: a escala é só o que o teste acrescenta.
    tipoSemRegra = (await um(`select id from eventos.tipo_evento where sigla = 'IPR' and regra_vagas = '{}'::jsonb`)).id as string;
    eventoId = await novoEvento("Imersao teste");
    funcaoStaff = (await escalas.carregarMontagem(eventoId))!.funcoes.find((funcao) => funcao.codigo === "STAFF")!.id;
    await escalas.adicionarVagaManual({ eventoId, funcaoId: funcaoStaff, quantidade: 4 }, quem("2026-12-01"));
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("evento misto: antes de D-100 as duas aguardam; em D-100 só a com voo libera; em D-40 a sem voo também", async () => {
    expect(await resumo("2026-12-30")).toEqual([
      { tipo: "COM_VOO", estado: "AGUARDANDO_LIBERACAO", pendencia: null },
      { tipo: "SEM_VOO", estado: "AGUARDANDO_LIBERACAO", pendencia: null },
    ]);
    expect(await resumo("2026-12-31")).toEqual([
      { tipo: "COM_VOO", estado: "PENDENTE_DE_CRIACAO", pendencia: { etapa: "ENVIO", responsavel: "OPERACIONAL", prazo: "2027-01-05", dias: 5, situacao: "NO_PRAZO" } },
      { tipo: "SEM_VOO", estado: "AGUARDANDO_LIBERACAO", pendencia: null },
    ]);
    expect((await resumo("2027-03-01"))[1]).toEqual({
      tipo: "SEM_VOO",
      estado: "PENDENTE_DE_CRIACAO",
      pendencia: { etapa: "ENVIO", responsavel: "OPERACIONAL", prazo: "2027-03-04", dias: 3, situacao: "NO_PRAZO" },
    });
    // Trilha em montagem não precisa de linha no banco.
    expect(await trilhasNoBanco()).toEqual([]);
  });

  it("cada pessoa cai na trilha do seu deslocamento; sem deslocamento é pendência de classificação", async () => {
    await escalar("Vera Voa", "VOO");
    await escalar("Caio Carona", "CARONA");
    await escalar("Nina Sem Deslocamento", null);
    const noDia = await situacao("2027-01-02");
    expect(noDia.trilhas.map(({ tipo, estado, pessoas }) => ({ tipo, estado, pessoas }))).toEqual([
      { tipo: "COM_VOO", estado: "EM_PREENCHIMENTO", pessoas: 1 },
      { tipo: "SEM_VOO", estado: "AGUARDANDO_LIBERACAO", pessoas: 2 },
    ]);
    expect(noDia.semClassificacao).toBe(1);
  });

  it("enviar no prazo leva as duas trilhas para a líder e guarda o prazo de cada uma no histórico", async () => {
    await escalas.enviarParaAprovacao({ eventoId, statusEsperado: "RASCUNHO" }, quem("2027-01-04"));
    expect(await trilhasNoBanco()).toEqual([
      { tipo: "COM_VOO", status: "AGUARDANDO_APROVACAO", enviada: true, aprovada: false },
      { tipo: "SEM_VOO", status: "AGUARDANDO_APROVACAO", enviada: true, aprovada: false },
    ]);
    expect(await historico("COM_VOO")).toEqual([
      { acao: "ENVIADA_APROVACAO", status_de: "EM_MONTAGEM", status_para: "AGUARDANDO_APROVACAO", comentario: null, dados: { tipo: "COM_VOO", etapa: "ENVIO", prazo: "2027-01-05", noPrazo: true, diasDeAtraso: 0 } },
    ]);
    expect((await historico("SEM_VOO"))[0]).toMatchObject({ dados: { tipo: "SEM_VOO", etapa: "ENVIO", prazo: "2027-03-04", noPrazo: true, diasDeAtraso: 0 } });
    expect((await resumo("2027-01-06"))[0]).toEqual({
      tipo: "COM_VOO",
      estado: "AGUARDANDO_APROVACAO",
      pendencia: { etapa: "APROVACAO", responsavel: "TATICO", prazo: "2027-01-10", dias: 4, situacao: "NO_PRAZO" },
    });
  });

  it("não aprovada: volta para quem monta com o prazo original; o reenvio sai atrasado", async () => {
    await escalas.devolverEscala({ eventoId, comentario: "Falta gente de avião." }, quem("2027-01-06"));
    expect((await trilhasNoBanco()).map((trilha) => (trilha as { status: string }).status)).toEqual(["DEVOLVIDA", "DEVOLVIDA"]);
    expect((await resumo("2027-01-07"))[0]).toEqual({
      tipo: "COM_VOO",
      estado: "DEVOLVIDA",
      pendencia: { etapa: "ENVIO", responsavel: "OPERACIONAL", prazo: "2027-01-05", dias: -2, situacao: "ATRASADO" },
    });

    await escalas.enviarParaAprovacao({ eventoId, statusEsperado: "DEVOLVIDA" }, quem("2027-01-07"));
    expect((await historico("COM_VOO")).slice(1)).toEqual([
      { acao: "DEVOLVIDA", status_de: "AGUARDANDO_APROVACAO", status_para: "DEVOLVIDA", comentario: "Falta gente de avião.", dados: { tipo: "COM_VOO" } },
      { acao: "ENVIADA_APROVACAO", status_de: "DEVOLVIDA", status_para: "AGUARDANDO_APROVACAO", comentario: null, dados: { tipo: "COM_VOO", etapa: "ENVIO", prazo: "2027-01-05", noPrazo: false, diasDeAtraso: 2 } },
    ]);
  });

  it("aprovar depois do prazo: a trilha fica aprovada e o atraso continua no histórico", async () => {
    // 12/01 ainda é atraso só para a líder da trilha com voo (prazo 10/01); a sem voo vence em 06/03.
    expect((await resumo("2027-01-12"))[0]).toMatchObject({ estado: "AGUARDANDO_APROVACAO", pendencia: { situacao: "ATRASADO", dias: -2 } });
    await escalas.aprovarEscala({ eventoId }, quem("2027-01-12"));
    expect(await trilhasNoBanco()).toEqual([
      { tipo: "COM_VOO", status: "APROVADA", enviada: true, aprovada: true },
      { tipo: "SEM_VOO", status: "APROVADA", enviada: true, aprovada: true },
    ]);
    expect((await historico("COM_VOO")).at(-1)).toEqual({
      acao: "APROVADA",
      status_de: "AGUARDANDO_APROVACAO",
      status_para: "APROVADA",
      comentario: null,
      dados: { tipo: "COM_VOO", etapa: "APROVACAO", prazo: "2027-01-10", noPrazo: false, diasDeAtraso: 2 },
    });
    expect((await historico("SEM_VOO")).at(-1)).toMatchObject({ acao: "APROVADA", dados: { etapa: "APROVACAO", prazo: "2027-03-06", noPrazo: true, diasDeAtraso: 0 } });
    expect(await resumo("2027-02-01")).toEqual([
      { tipo: "COM_VOO", estado: "APROVADA", pendencia: null },
      { tipo: "SEM_VOO", estado: "APROVADA", pendencia: null },
    ]);
  });

  it("aprovação repetida é recusada e não duplica trilha nem histórico", async () => {
    const antes = await um(`select count(*)::int as linhas from eventos.registro_acao where entidade = 'TRILHA_ESCALA'`);
    await expect(escalas.aprovarEscala({ eventoId }, quem("2027-01-12"))).rejects.toBeInstanceOf(RegraDeNegocioError);
    expect(await um(`select count(*)::int as linhas from eventos.registro_acao where entidade = 'TRILHA_ESCALA'`)).toEqual(antes);
    expect(await um(`select count(*)::int as trilhas from eventos.trilha_escala where evento_id = $1`, [eventoId])).toEqual({ trilhas: 2 });
  });

  it("comunicar não mexe na trilha; reabrir volta as duas para a montagem e limpa a aprovação", async () => {
    await banco.sql(`update eventos.evento set status_escala = 'COMUNICADA' where id = $1`, [eventoId]);
    await escalas.reabrirEscala({ eventoId, statusEsperado: "COMUNICADA", motivo: "Trocar gente" }, quem("2027-01-20"));
    expect(await trilhasNoBanco()).toEqual([
      { tipo: "COM_VOO", status: "EM_MONTAGEM", enviada: true, aprovada: false },
      { tipo: "SEM_VOO", status: "EM_MONTAGEM", enviada: true, aprovada: false },
    ]);
    expect((await historico("SEM_VOO")).at(-1)).toEqual({ acao: "REABERTA", status_de: "APROVADA", status_para: "EM_MONTAGEM", comentario: "Trocar gente", dados: { tipo: "SEM_VOO" } });
    // De volta à montagem, o prazo de quem monta é o original: a com voo está atrasada, a sem voo ainda nem liberou.
    expect(await resumo("2027-01-20")).toEqual([
      { tipo: "COM_VOO", estado: "EM_PREENCHIMENTO", pendencia: { etapa: "ENVIO", responsavel: "OPERACIONAL", prazo: "2027-01-05", dias: -15, situacao: "ATRASADO" } },
      { tipo: "SEM_VOO", estado: "AGUARDANDO_LIBERACAO", pendencia: null },
    ]);
  });

  it("os dias dos marcos vêm da configuração", async () => {
    const chaves = CHAVES_DOS_MARCOS.SEM_VOO;
    await banco.sql(`insert into eventos.configuracao (chave, valor) values ($1, '60'), ($2, '50'), ($3, '45')`, [chaves.liberacao, chaves.envio, chaves.aprovacao]);
    const comConfiguracao = await situacao("2027-01-20");
    expect(comConfiguracao.prazos.marcos.SEM_VOO).toEqual({ liberacao: 60, envio: 50, aprovacao: 45 });
    expect(comConfiguracao.trilhas[1]!.marcos).toEqual({ liberacao: "2027-02-09", envio: "2027-02-19", aprovacao: "2027-02-24" });
    expect(comConfiguracao.trilhas[0]!.marcos).toEqual({ liberacao: "2026-12-31", envio: "2027-01-05", aprovacao: "2027-01-10" });
    await banco.sql(`delete from eventos.configuracao where chave like 'prazo_%'`);
  });

  it("escala de avião não se aplica: evento marcado sem voo ou do polo de casa, sem ninguém de avião", async () => {
    const poloDeCasa = (await um(`insert into core.polo (codigo, nome) values ('AM', 'Americana') returning id`)).id as string;
    const emCasa = await novoEvento("Imersao em casa", { poloId: poloDeCasa });
    expect(await resumo("2027-02-01", emCasa)).toEqual([
      { tipo: "COM_VOO", estado: "NAO_SE_APLICA", pendencia: null },
      { tipo: "SEM_VOO", estado: "AGUARDANDO_LIBERACAO", pendencia: null },
    ]);

    const semVoo = await novoEvento("Imersao sem voo");
    expect((await resumo("2027-02-01", semVoo))[0]).toMatchObject({ estado: "PENDENTE_DE_CRIACAO", pendencia: { situacao: "ATRASADO" } });
    await banco.sql(`update eventos.evento set sem_voo = true where id = $1`, [semVoo]);
    expect((await resumo("2027-02-01", semVoo))[0]).toEqual({ tipo: "COM_VOO", estado: "NAO_SE_APLICA", pendencia: null });

    // No evento principal a Vera vai de avião: mesmo marcado sem voo, a trilha dela continua existindo.
    await banco.sql(`update eventos.evento set sem_voo = true where id = $1`, [eventoId]);
    expect((await resumo("2027-01-20"))[0]).toMatchObject({ estado: "EM_PREENCHIMENTO" });
    await banco.sql(`update eventos.evento set sem_voo = false where id = $1`, [eventoId]);
  });

  it("evento cancelado fica só para consulta: sem pendência", async () => {
    const cancelado = await novoEvento("Imersao cancelada");
    await banco.sql(`update eventos.evento set status = 'CANCELADO' where id = $1`, [cancelado]);
    expect(await resumo("2027-02-01", cancelado)).toEqual([
      { tipo: "COM_VOO", estado: "PENDENTE_DE_CRIACAO", pendencia: null },
      { tipo: "SEM_VOO", estado: "AGUARDANDO_LIBERACAO", pendencia: null },
    ]);
  });

  it("Masterclass não tem trilha: concluir a escala não cria nenhuma", async () => {
    const tipoMasterclass = (await um(`select id from eventos.tipo_evento where sigla = 'MC'`)).id as string;
    const masterclass = await novoEvento("Masterclass teste", { tipo: tipoMasterclass });
    const staff = (await escalas.carregarMontagem(masterclass))!.funcoes.find((funcao) => funcao.codigo === "STAFF")!;
    await escalas.adicionarVagaManual({ eventoId: masterclass, funcaoId: staff.id, quantidade: 1 }, quem("2027-01-04"));
    await expect(escalas.enviarParaAprovacao({ eventoId: masterclass, statusEsperado: "RASCUNHO" }, quem("2027-01-04"))).resolves.toMatchObject({ semAprovacao: true });
    expect(await trilhasNoBanco(masterclass)).toEqual([]);
    expect((await situacao("2027-01-04", masterclass)).trilhas).toEqual([]);
  });

  it("evento que não existe", async () => {
    expect(await escalas.carregarTrilhasDoEvento("00000000-0000-7000-8000-000000000000", dia("2027-01-04"))).toBeNull();
  });

  it("papéis: o app cria e atualiza trilha, mas não apaga; a leitura só lê; o worker só lê (para os avisos de prazo)", async () => {
    const NEGADO = /permission denied/;
    expect(await banco.comoPapel("app_eventos", `update eventos.trilha_escala set atualizado_em = now() where evento_id = $1 returning tipo`, [eventoId])).toHaveLength(2);
    await expect(banco.comoPapel("app_eventos", `delete from eventos.trilha_escala where evento_id = $1`, [eventoId])).rejects.toThrow(NEGADO);
    expect(await banco.comoPapel("app_eventos_leitura", `select tipo from eventos.trilha_escala where evento_id = $1`, [eventoId])).toHaveLength(2);
    await expect(banco.comoPapel("app_eventos_leitura", `update eventos.trilha_escala set atualizado_em = now()`)).rejects.toThrow(NEGADO);
    // Desde a 0025 o worker lê as trilhas para gerar os avisos do dia; continua sem escrever nelas.
    expect(await banco.comoPapel("app_eventos_worker", `select tipo from eventos.trilha_escala where evento_id = $1`, [eventoId])).toHaveLength(2);
    await expect(banco.comoPapel("app_eventos_worker", `update eventos.trilha_escala set atualizado_em = now()`)).rejects.toThrow(NEGADO);
  });
});
