import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Db } from "@/core/db/database";
import { ConflitoDeVersaoError } from "@/fluxos/_base";
import { meuCadastroSchema } from "@/modules/pessoas";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { salvarMeuCadastro, type StaffDaSessao, staffDaIdentidade } from "../meu-cadastro";
import { salvarPerfilDoStaff } from "..";

const banco = vi.hoisted(() => ({ leitura: null as Db | null, escrita: null as Db | null }));

vi.mock("@/fluxos/_base", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    bancoParaLeitura: async () => banco.leitura!,
    transacao: async (_ator: unknown, trabalho: (tx: never) => Promise<unknown>) => (await import("@/fluxos/_base/banco")).transacaoNoBanco(banco.escrita!, trabalho as never),
  };
});
vi.mock("@/core/integrations/localizacao/localizacao", () => ({
  localizarEndereco: async () => null,
  localizarCep: async () => null,
}));

describe.skipIf(!TEST_DATABASE_URL)("corrida do PATCH como app_eventos", () => {
  let teste: BancoDeTeste;
  let app: ReturnType<BancoDeTeste["dbComoPapel"]>;
  let fichaId: string;
  let meuId: string;
  let staff: StaffDaSessao;
  const agora = new Date("2026-12-08T18:00:00Z");

  const um = async (texto: string, params: unknown[] = []) => ((await teste.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const registros = async (pessoaId: string) =>
    (await um(`select count(*)::int as n from eventos.registro_acao where entidade = 'PESSOA' and entidade_id = $1`, [pessoaId])).n as number;

  beforeAll(async () => {
    teste = await criarBancoDeTeste();
    app = teste.dbComoPapel("app_eventos");
    banco.leitura = teste.db;
    banco.escrita = app.db;
    await teste.sql(`insert into core.polo (codigo, nome) values ('CPS', 'Campinas')`);
    const { id: usuarioId } = (await um(`insert into core.usuario (email) values ('ana-corrida@exemplo.test') returning id`)) as { id: string };
    const { id: pessoaId } = (await um(`insert into core.pessoa (usuario_id, nome_completo, email) values ($1, 'Ana Corrida', 'ana-corrida@exemplo.test') returning id`, [usuarioId])) as { id: string };
    await teste.sql(`insert into eventos.pessoa_evento (pessoa_id, possui_camiseta) values ($1, false)`, [pessoaId]);
    meuId = pessoaId;
    staff = (await staffDaIdentidade({ email: "ana-corrida@exemplo.test" }))!;
    const { id: outra } = (await um(`insert into core.pessoa (nome_completo) values ('Bruno Corrida') returning id`)) as { id: string };
    await teste.sql(`insert into eventos.pessoa_evento (pessoa_id, possui_camiseta) values ($1, false)`, [outra]);
    fichaId = outra;
  }, 60_000);

  afterAll(async () => {
    await app?.encerrar();
    await teste?.encerrar();
  });

  function umOkEUmConflito(resultados: PromiseSettledResult<unknown>[]) {
    const ok = resultados.filter((resultado) => resultado.status === "fulfilled");
    const conflitos = resultados.filter((resultado) => resultado.status === "rejected" && resultado.reason instanceof ConflitoDeVersaoError);
    expect(ok).toHaveLength(1);
    expect(conflitos).toHaveLength(1);
  }

  it("duas fichas com o mesmo antes: uma grava, a outra dá 409 e só um registro", async () => {
    const antes = await registros(fichaId);
    const pedido = { pessoaId: fichaId, sexo: null, camisetaModelo: null, camisetaTamanho: null, possuiCamiseta: { antes: false as const, depois: true as const } };
    const ator = { usuarioId: staff.usuarioId, pessoaId: null, origem: "LOCAL" as const };
    const resultados = await Promise.allSettled([salvarPerfilDoStaff(pedido, ator, agora), salvarPerfilDoStaff(pedido, ator, agora)]);
    umOkEUmConflito(resultados);
    expect(await registros(fichaId)).toBe(antes + 1);
    expect(await um(`select possui_camiseta from eventos.pessoa_evento where pessoa_id = $1`, [fichaId])).toEqual({ possui_camiseta: true });
  });

  it("dois Meu cadastro com o mesmo antes: uma grava, a outra dá 409 e só um registro", async () => {
    const antes = await registros(meuId);
    const dados = meuCadastroSchema.parse({
      poloCodigo: "CPS",
      sexo: "F",
      camisetaModelo: "CAMISETA",
      camisetaTamanho: "M",
      funcoes: [],
      cidade: "Campinas",
      uf: "SP",
      temCarro: "NAO",
      possuiCamiseta: { antes: false, depois: true },
    });
    const ator = { usuarioId: staff.usuarioId, pessoaId: staff.pessoaId, origem: "SESSAO" as const };
    const resultados = await Promise.allSettled([salvarMeuCadastro(dados, staff, ator, agora), salvarMeuCadastro(dados, staff, ator, agora)]);
    umOkEUmConflito(resultados);
    expect(await registros(meuId)).toBe(antes + 1);
    expect(await um(`select possui_camiseta from eventos.pessoa_evento where pessoa_id = $1`, [meuId])).toEqual({ possui_camiseta: true });
  });
});
