import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { criarRepositorioVagas, gerarVagasDoEvento } from "@/modules/escala";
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

describe.skipIf(!TEST_DATABASE_URL)("sugestão de Staff desconta o apoio na mesma consulta", () => {
  let banco: BancoDeTeste;
  let usuarioId: string;
  let eventoId: string;

  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    estado.banco = banco;
    usuarioId = (await um(`insert into core.usuario (email, nome_usuario) values ('time-staff@exemplo.test', 'Quem monta') returning id`)).id as string;
    const tipo = (await um(`select id from eventos.tipo_evento where sigla = 'ASM'`)).id as string;
    eventoId = (
      await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id, expectativa_publico)
         values ('ASM apoio', 'ASM_APOIO', '2027-05-10T12:00:00Z', '2027-05-12T21:00:00Z', 'PLANEJADO', $1, 100) returning id`,
        [tipo],
      )
    ).id as string;
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  const gerar = () => gerarVagasDoEvento(criarRepositorioVagas(banco.db, { origem: "USUARIO", usuarioId }), eventoId);

  const quantidade = async (codigo: string) =>
    (await um(
      `select e.quantidade_vagas from eventos.escala e join eventos.funcao f on f.id = e.funcao_id
        where e.evento_id = $1 and f.codigo = $2 and e.deleted_at is null`,
      [eventoId, codigo],
    )) as { quantidade_vagas: number };

  const pessoa = async (nome: string) => (await um(`insert into core.pessoa (nome_completo) values ($1) returning id`, [nome])).id as string;

  const convocar = async (pessoaId: string, codigo: string, status: string) => {
    const linha = await quantidade(codigo);
    if (!linha) throw new Error(`sem linha de ${codigo}`);
    const escalaId = (
      await um(
        `select e.id from eventos.escala e join eventos.funcao f on f.id = e.funcao_id
          where e.evento_id = $1 and f.codigo = $2 and e.deleted_at is null`,
        [eventoId, codigo],
      )
    ).id as string;
    await banco.sql(`insert into eventos.convocacao (escala_id, pessoa_id, status, principal) values ($1, $2, $3, $4)`, [
      escalaId,
      pessoaId,
      status,
      status === "ACEITA",
    ]);
  };

  it("desconta uma vez quem está aceito em duas funções e ignora sugerida, convidada, recusa e cancelamento", async () => {
    expect((await gerar()).situacao).toBe("GERADA");
    expect(await quantidade("STAFF")).toEqual({ quantidade_vagas: 4 });

    const ana = await pessoa("Ana Apoio");
    const bia = await pessoa("Bia Recusou");
    const caio = await pessoa("Caio Saiu");
    const eva = await pessoa("Eva Sugerida");
    const felipe = await pessoa("Felipe Convidado");
    await convocar(ana, "DJ", "ACEITA");
    await convocar(ana, "FOTOGRAFO", "ACEITA");
    await convocar(bia, "SOCIAL_MEDIA", "RECUSADA");
    await convocar(eva, "SOCIAL_MEDIA", "SUGERIDA");
    await convocar(felipe, "DJ", "CONVIDADA");

    const palestrante = (await um(`select id from eventos.funcao where codigo = 'PALESTRANTE'`)).id as string;
    await banco.sql(
      `insert into eventos.escala (evento_id, funcao_id, data, hora_inicio, hora_fim, quantidade_vagas, status, origem)
       values ($1, $2, '2027-05-10', '08:00', '18:00', 2, 'ABERTA', 'MANUAL')`,
      [eventoId, palestrante],
    );
    await convocar(caio, "PALESTRANTE", "CANCELADA");

    const naTela = (await escalas.carregarMontagem(eventoId))!;
    const staff = naTela.resumo.linhas.find((linha) => linha.funcao === "STAFF")!;
    expect(staff.sugerido).toBe(3);
    expect(staff.quantidade).toBe(4);
    expect(naTela.resumo.descontoDoStaff).toEqual({ pessoas: 1, funcoes: ["DJ", "Fotógrafo"] });
    expect(naTela.resumo.sugestoesMudadas).toEqual([]);

    expect((await gerar()).situacao).toBe("GERADA");
    expect(await quantidade("STAFF")).toEqual({ quantidade_vagas: 3 });

    await banco.sql(
      `update eventos.escala e set confirmada_em = now(), confirmada_por = $2
        from eventos.funcao f
       where f.id = e.funcao_id and e.evento_id = $1 and f.codigo = 'STAFF'`,
      [eventoId, usuarioId],
    );
    const duda = await pessoa("Duda Palco");
    await convocar(duda, "PALESTRANTE", "ACEITA");

    const depois = (await escalas.carregarMontagem(eventoId))!;
    const staffConfirmado = depois.resumo.linhas.find((linha) => linha.funcao === "STAFF")!;
    expect(staffConfirmado.sugerido).toBe(2);
    expect(staffConfirmado.quantidade).toBe(3);
    expect(depois.resumo.sugestoesMudadas).toEqual([{ nomeDaFuncao: "Staff", sugerido: 2, confirmado: 3 }]);

    const recalculo = await gerar();
    expect(recalculo.situacao === "GERADA" || recalculo.situacao === "SEM_MUDANCA").toBe(true);
    if (recalculo.situacao !== "GERADA" && recalculo.situacao !== "SEM_MUDANCA") return;
    expect(recalculo.plano.atualizar.find((item) => item.funcao === "STAFF")).toBeUndefined();
    expect(recalculo.plano.avisos.join(" ")).toContain("STAFF");
    expect(await quantidade("STAFF")).toEqual({ quantidade_vagas: 3 });
  });
});
