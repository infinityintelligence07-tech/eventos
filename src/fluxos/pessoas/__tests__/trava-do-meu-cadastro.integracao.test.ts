import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Db } from "@/core/db/database";
import { meuCadastroSchema } from "@/modules/pessoas";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { salvarMeuCadastro, type StaffDaSessao } from "../meu-cadastro";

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

describe.skipIf(!TEST_DATABASE_URL)("trava do Meu cadastro nas funções", () => {
  let teste: BancoDeTeste;
  let app: ReturnType<BancoDeTeste["dbComoPapel"]>;
  let staff: StaffDaSessao;
  let staffId: string;
  let djId: string;
  const agora = new Date("2026-12-08T18:00:00Z");

  const um = async (texto: string, params: unknown[] = []) => ((await teste.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const codigos = async () =>
    (
      (await teste.sql(
        `select f.codigo from eventos.pessoa_funcao pf join eventos.funcao f on f.id = pf.funcao_id where pf.pessoa_id = $1 order by f.codigo`,
        [staff.pessoaId],
      )) as { codigo: string }[]
    ).map((linha) => linha.codigo);

  beforeAll(async () => {
    teste = await criarBancoDeTeste();
    app = teste.dbComoPapel("app_eventos");
    banco.leitura = teste.db;
    banco.escrita = app.db;
    const { id: poloId } = (await um(`insert into core.polo (codigo, nome) values ('CPS', 'Campinas') returning id`)) as { id: string };
    const { id: usuarioId } = (await um(`insert into core.usuario (email) values ('ana-trava@exemplo.test') returning id`)) as { id: string };
    const { id: pessoaId } = (await um(`insert into core.pessoa (usuario_id, nome_completo, email) values ($1, 'Ana Trava', 'ana-trava@exemplo.test') returning id`, [usuarioId])) as { id: string };
    // Perfil já igual ao formulário: o UPDATE de pessoa_evento não acontece antes da leitura das funções.
    await teste.sql(
      `insert into eventos.pessoa_evento (pessoa_id, sexo, camiseta_modelo, camiseta_tamanho, polo_id, cidade, uf) values ($1, 'F', 'CAMISETA', 'M', $2, 'Campinas', 'SP')`,
      [pessoaId, poloId],
    );
    staff = { usuarioId, pessoaId, nome: "Ana Trava", email: "ana-trava@exemplo.test" };
    staffId = (await um(`select id from eventos.funcao where codigo = 'STAFF'`)).id as string;
    djId = (await um(`select id from eventos.funcao where codigo = 'DJ'`)).id as string;
  }, 60_000);

  afterAll(async () => {
    await app?.encerrar();
    await teste?.encerrar();
  });

  it("duas gravações de funções da mesma pessoa não se perdem nem entram em deadlock", async () => {
    const base = {
      poloCodigo: "CPS",
      sexo: "F" as const,
      camisetaModelo: "CAMISETA" as const,
      camisetaTamanho: "M" as const,
      cidade: "Campinas",
      uf: "SP",
      temCarro: "NAO" as const,
    };
    const comStaff = meuCadastroSchema.parse({ ...base, funcoes: [staffId] });
    const comDj = meuCadastroSchema.parse({ ...base, funcoes: [djId] });
    const ator = { usuarioId: staff.usuarioId, pessoaId: staff.pessoaId, origem: "SESSAO" as const };
    const resultados = await Promise.allSettled([salvarMeuCadastro(comStaff, staff, ator, agora), salvarMeuCadastro(comDj, staff, ator, agora)]);
    const falhas = resultados.filter((resultado) => resultado.status === "rejected");
    expect(falhas.map((falha) => (falha.status === "rejected" ? String((falha.reason as { code?: string }).code ?? falha.reason) : ""))).toEqual([]);
    // Com a trava, a segunda lê o que a primeira gravou e, pela regra do staff, tira o TRAINEE que o formulário dela não marcou.
    // O conjunto final é o de uma das duas ordens, nunca a união das duas.
    const finais = await codigos();
    expect([["DJ"], ["STAFF"]]).toContainEqual(finais);
  });
});
