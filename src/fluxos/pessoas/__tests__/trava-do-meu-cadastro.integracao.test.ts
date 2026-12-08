import { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import type { Db } from "@/core/db/database";
import { meuCadastroSchema } from "@/modules/pessoas";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { salvarMeuCadastro, type StaffDaSessao, staffDaIdentidade } from "../meu-cadastro";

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

const PRAZO_MS = 5_000;

describe.skipIf(!TEST_DATABASE_URL)("trava do Meu cadastro nas funções", () => {
  let teste: BancoDeTeste;
  let app: ReturnType<BancoDeTeste["dbComoPapel"]>;
  let staff: StaffDaSessao;
  let staffId: string;
  let conexaoDaTrava: Client | null = null;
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
    staff = (await staffDaIdentidade({ email: "ana-trava@exemplo.test" }))!;
    staffId = (await um(`select id from eventos.funcao where codigo = 'STAFF'`)).id as string;
  }, 60_000);

  afterEach(async () => {
    const conexao = conexaoDaTrava;
    conexaoDaTrava = null;
    if (!conexao) return;
    await conexao.query("ROLLBACK").catch(() => undefined);
    await conexao.end().catch(() => undefined);
  });

  afterAll(async () => {
    await app?.encerrar();
    await teste?.encerrar();
  });

  async function apareceu(consulta: string): Promise<boolean> {
    const limite = Date.now() + PRAZO_MS;
    while (Date.now() < limite) {
      const linhas = (await teste.sql(consulta)) as unknown[];
      if (linhas.length > 0) return true;
    }
    return false;
  }

  it("o FOR UPDATE de travarStaff segura o Meu cadastro até a primeira transação soltar", async () => {
    const nome = (await um("select current_database() as nome")).nome as string;
    const url = new URL(TEST_DATABASE_URL!);
    url.pathname = `/${nome}`;
    const conexao = new Client({ connectionString: url.toString() });
    conexaoDaTrava = conexao;
    await conexao.connect();
    let gravacao: Promise<unknown> | undefined;
    try {
      await conexao.query("BEGIN");
      await conexao.query("SET LOCAL lock_timeout = '3s'");
      await conexao.query("SET LOCAL statement_timeout = '10s'");
      // O mesmo SELECT de travarStaff: segura a linha e não grava nada.
      await conexao.query("SELECT pessoa_id FROM eventos.pessoa_evento WHERE pessoa_id = $1 FOR UPDATE", [staff.pessoaId]);
      const segurou = await apareceu(`
        select 1
          from pg_locks l
          join pg_stat_activity a on a.pid = l.pid
         where a.datname = current_database()
           and a.pid <> pg_backend_pid()
           and a.state = 'idle in transaction'
           and l.relation = 'eventos.pessoa_evento'::regclass
           and l.granted
           and l.mode = 'RowShareLock'
         limit 1`);
      expect(segurou).toBe(true);

      const pedido = meuCadastroSchema.parse({
        poloCodigo: "CPS",
        sexo: "F",
        camisetaModelo: "CAMISETA",
        camisetaTamanho: "M",
        cidade: "Campinas",
        uf: "SP",
        temCarro: "NAO",
        funcoes: [staffId],
      });
      const ator = { usuarioId: staff.usuarioId, pessoaId: staff.pessoaId, origem: "SESSAO" as const };
      gravacao = salvarMeuCadastro(pedido, staff, ator, agora);
      // Sem o FOR UPDATE de travarStaff o select não espera. Um UPDATE posterior pode esperar,
      // mas a query à espera não é o "for update": a asserção fica vermelha.
      const bloqueou = await apareceu(`
        select 1
          from pg_stat_activity a
         where a.datname = current_database()
           and a.pid <> pg_backend_pid()
           and a.wait_event_type = 'Lock'
           and a.query ilike '%for update%'
           and a.query ilike '%pessoa_evento%'
           and exists (
             select 1 from pg_stat_activity dona
              where dona.state = 'idle in transaction'
                and dona.pid = any (pg_blocking_pids(a.pid))
           )
         limit 1`);
      expect(bloqueou).toBe(true);
    } finally {
      await conexao.query("ROLLBACK").catch(() => undefined);
      await conexao.end().catch(() => undefined);
      conexaoDaTrava = null;
      if (gravacao) await Promise.allSettled([gravacao]);
    }
    expect(await codigos()).toEqual(["STAFF"]);
  }, 25_000);
});
