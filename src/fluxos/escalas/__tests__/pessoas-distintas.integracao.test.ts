import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { carregarResumoDoEvento } from "@/fluxos/eventos";
import { dicaDasPessoasNaTrilha, textoDasPessoasNaTrilha } from "@/modules/escala";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import * as escalas from "..";

const estado = vi.hoisted(() => ({ banco: null as BancoDeTeste | null }));

vi.mock("@/fluxos/_base", async (original) => {
  const base = await original<typeof import("@/fluxos/_base")>();
  return {
    ...base,
    transacao: async (_ator: unknown, trabalho: (tx: never) => Promise<unknown>) => (await import("@/fluxos/_base/banco")).transacaoNoBanco(estado.banco!.db, trabalho as never),
    bancoParaLeitura: async () => estado.banco!.db,
  };
});

describe.skipIf(!TEST_DATABASE_URL)("pessoa em duas funções conta uma vez", () => {
  let banco: BancoDeTeste;
  let usuarioId: string;
  let eventoId: string;

  const dia = (data: string) => new Date(`${data}T15:00:00Z`);
  const quem = (data: string) => ({ ator: { usuarioId, pessoaId: null, origem: "LOCAL" as const }, agora: dia(data) });
  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    estado.banco = banco;
    usuarioId = (await um(`insert into core.usuario (email, nome_usuario) values ('time@exemplo.test', 'Quem monta') returning id`)).id as string;
    const tipo = (await um(`select id from eventos.tipo_evento where sigla = 'IPR' and regra_vagas = '{}'::jsonb`)).id as string;
    eventoId = (
      await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id) values ('Duas funcoes', 'DUAS_FUNCOES', '2027-04-10T12:00:00Z', '2027-04-12T21:00:00Z', 'PLANEJADO', $1) returning id`,
        [tipo],
      )
    ).id as string;
    const funcoes = (await escalas.carregarMontagem(eventoId))!.funcoes;
    const staff = funcoes.find((funcao) => funcao.codigo === "STAFF")!.id;
    const dj = funcoes.find((funcao) => funcao.codigo === "DJ")!.id;
    const staffId = (await escalas.adicionarVagaManual({ eventoId, funcaoId: staff, quantidade: 2 }, quem("2026-12-01"))).escalaId;
    const djId = (await escalas.adicionarVagaManual({ eventoId, funcaoId: dj, quantidade: 1 }, quem("2026-12-01"))).escalaId;
    const pessoaId = (await um(`insert into core.pessoa (nome_completo) values ('Ana Duas') returning id`)).id as string;
    await banco.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [pessoaId]);
    await escalas.porNaVaga({ eventoId, escalaId: staffId, pessoaId }, quem("2026-12-20"));
    await escalas.porNaVaga({ eventoId, escalaId: djId, pessoaId }, quem("2026-12-20"));
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("resumo, quadro e aprovação contam a pessoa uma vez; cada função continua preenchida", async () => {
    const montagem = (await escalas.carregarMontagem(eventoId))!;
    expect(montagem.resumo).toMatchObject({ vagas: 3, preenchidas: 2, pessoas: 1, vagasAbertas: 1 });
    expect(montagem.resumo.linhas.map((linha) => linha.ativas).sort()).toEqual([1, 1]);

    const resumo = (await carregarResumoDoEvento(eventoId))!;
    expect(resumo.vagas).toMatchObject({ preenchidas: 2, pessoas: 1 });
    expect(resumo.andamento.find((etapa) => etapa.chave === "escala")!.detalhe).toBe("2 de 3 vagas · 1 pessoa");

    const trilhas = (await escalas.carregarTrilhasDoEvento(eventoId, dia("2027-01-02")))!;
    expect(trilhas.trilhas.reduce((soma, trilha) => soma + trilha.pessoas, 0)).toBe(1);

    const quadro = await escalas.carregarQuadroDasTrilhas(dia("2027-01-02"));
    const doQuadro = quadro.eventos.find((evento) => evento.id === eventoId)!;
    expect(doQuadro.preenchidas).toBe(2);
    expect(doQuadro.pessoas.COM_VOO + doQuadro.pessoas.SEM_VOO + doQuadro.pessoas.semClassificacao).toBe(1);
    const semVooNoQuadro = quadro.trilhas.find((trilha) => trilha.evento.id === eventoId && trilha.tipo === "SEM_VOO")!;
    expect(semVooNoQuadro).toMatchObject({ pessoas: 1 });
    expect(textoDasPessoasNaTrilha(semVooNoQuadro)).toBe("1 pessoa · 2 de 3 vagas");
    expect(dicaDasPessoasNaTrilha(semVooNoQuadro)).toBe("Quem está em duas funções preenche as duas vagas e conta uma vez no total de pessoas.");
    const comVooNoQuadro = quadro.trilhas.find((trilha) => trilha.evento.id === eventoId && trilha.tipo === "COM_VOO")!;
    expect(dicaDasPessoasNaTrilha(comVooNoQuadro)).toBeUndefined();

    await escalas.enviarParaAprovacao({ eventoId, statusEsperado: "RASCUNHO" }, quem("2027-01-02"));
    const fila = await escalas.carregarAprovacaoPorTrilha(dia("2027-01-02"));
    const semVoo = fila.paraAprovar.find((trilha) => trilha.eventoId === eventoId && trilha.tipo === "SEM_VOO")!;
    expect(semVoo.pessoas).toBe(1);
    expect(semVoo.porFuncao).toHaveLength(1);
    expect(semVoo.porFuncao.reduce((soma, funcao) => soma + funcao.pessoas, 0)).toBe(1);
  });
});
