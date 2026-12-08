import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { schema } from "@/core/db/database";
import { criarRepositorioPerfil } from "@/modules/pessoas";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

// GDT-14 C1 / T12. Duas sessões, mais uma que só segura pessoa_evento para a função parar no meio.
// (a) ordem invertida: a sessão A trava pessoa_evento e, com a função já segurando pessoa, trava pessoa. 40P01.
// (b) ordem certa: travarStaff (pessoa → pessoa_evento) com a função no meio. Sem deadlock.
// core.editar_meu_contato não está neste repositório (proposta do GH). O lock de pessoa dela é o FOR UPDATE
// da sessão A em (a); o salvar do app é travarStaff, exercido em (b).

const FUNCAO = `select resultado from eventos.sincronizar_colaborador(77, 'staff.trava@exemplo.test', 'Staff Trava', '11900005555', true, true, array[]::text[])`;

function codigo(erro: unknown): string | undefined {
  const vistos = new Set<unknown>();
  let atual: unknown = erro;
  while (atual && typeof atual === "object" && !vistos.has(atual)) {
    vistos.add(atual);
    const valor = (atual as { code?: unknown }).code;
    if (typeof valor === "string" && /^[0-9A-Z]{5}$/.test(valor)) return valor;
    atual = atual instanceof Error ? atual.cause : (atual as { cause?: unknown }).cause;
  }
  return undefined;
}

function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

async function ateQue(prova: () => Promise<boolean>, descricao: string): Promise<void> {
  const limite = Date.now() + 8_000;
  while (Date.now() < limite) {
    if (await prova()) return;
    await esperar(40);
  }
  throw new Error(`tempo esgotado: ${descricao}`);
}

describe.skipIf(!TEST_DATABASE_URL)("ordem das travas pessoa → pessoa_evento", () => {
  let banco: BancoDeTeste;
  let url = "";
  let pessoaId = "";

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    const nome = ((await banco.sql(`select current_database() as nome`)) as { nome: string }[])[0]!.nome;
    const base = new URL(TEST_DATABASE_URL!);
    base.pathname = `/${nome}`;
    url = base.toString();
    const usuario = ((await banco.sql(
      `insert into core.usuario (email, ativo) values ('staff.trava@exemplo.test', true) returning id`,
    )) as { id: string }[])[0]!;
    pessoaId = ((await banco.sql(
      `insert into core.pessoa (usuario_id, nome_completo, email, telefone, ativo) values ($1, 'Staff Trava', 'staff.trava@exemplo.test', '11900005555', true) returning id`,
      [usuario.id],
    )) as { id: string }[])[0]!.id;
    await banco.sql(`insert into eventos.pessoa_evento (pessoa_id, iam_control_user_id) values ($1, 77)`, [pessoaId]);
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  async function cliente(papel?: "app_eventos_worker"): Promise<Client> {
    const conexao = new Client({ connectionString: url });
    await conexao.connect();
    if (papel) await conexao.query(`SET ROLE ${papel}`);
    await conexao.query("SET deadlock_timeout = '200ms'");
    return conexao;
  }

  async function pid(conexao: Client): Promise<number> {
    const linha = await conexao.query<{ pid: string }>("select pg_backend_pid()::text as pid");
    return Number(linha.rows[0]?.pid);
  }

  async function estaEsperando(quem: Client, alvo: number): Promise<boolean> {
    const linha = await quem.query<{ esperando: boolean }>("select cardinality(pg_blocking_pids($1::int)) > 0 as esperando", [alvo]);
    return linha.rows[0]?.esperando === true;
  }

  it("(a) ordem invertida: pessoa_evento e depois pessoa termina em 40P01", async () => {
    const a = await cliente();
    const b = await cliente("app_eventos_worker");
    const codigos: string[] = [];
    try {
      await a.query("BEGIN");
      await a.query("select pessoa_id from eventos.pessoa_evento where pessoa_id = $1 for update", [pessoaId]);
      const pidB = await pid(b);
      let encerrouB = false;
      const ladoB = b
        .query(FUNCAO)
        .then(() => undefined, (erro: unknown) => {
          codigos.push(codigo(erro) ?? "sem-codigo");
        })
        .finally(() => {
          encerrouB = true;
        });
      await ateQue(async () => encerrouB || (await estaEsperando(a, pidB)), "função esperando pessoa_evento");
      expect(encerrouB).toBe(false);
      try {
        await a.query("select id from core.pessoa where id = $1 for update", [pessoaId]);
        await a.query("COMMIT");
      } catch (erro: unknown) {
        codigos.push(codigo(erro) ?? "sem-codigo");
        await a.query("ROLLBACK").catch(() => undefined);
      }
      await ladoB;
    } finally {
      await a.query("ROLLBACK").catch(() => undefined);
      await b.query("ROLLBACK").catch(() => undefined);
      await a.end();
      await b.end();
    }
    expect(codigos).toContain("40P01");
  }, 20_000);

  it("(b) travarStaff com a função no meio, pessoa antes de pessoa_evento, termina sem deadlock", async () => {
    // C segura pessoa_evento. O salvar entra primeiro e para nessa trava (já com pessoa, na ordem certa).
    // A função entra depois. Ao soltar C, a fila entrega pessoa_evento ao salvar; a função segue. Ordem
    // invertida no salvar deixa a função com pessoa e o salvar com pessoa_evento: 40P01.
    const segura = await cliente();
    const b = await cliente("app_eventos_worker");
    const pool = new Pool({ connectionString: url, max: 1 });
    const db = drizzle({ client: pool, schema });
    let pidA = 0;
    try {
      await segura.query("BEGIN");
      await segura.query("select pessoa_id from eventos.pessoa_evento where pessoa_id = $1 for update", [pessoaId]);
      const ladoA = db.transaction(async (tx) => {
        const linha = await tx.execute<{ pid: string }>(sql`select pg_backend_pid()::text as pid`);
        pidA = Number(linha.rows[0]?.pid);
        await tx.execute(sql`select set_config('deadlock_timeout', '200ms', true)`);
        return criarRepositorioPerfil(tx).travarStaff(pessoaId);
      });
      await ateQue(async () => pidA > 0 && (await estaEsperando(segura, pidA)), "salvar esperando pessoa_evento");

      const pidB = await pid(b);
      let encerrouB = false;
      const ladoB = b
        .query(FUNCAO)
        .then(
          (resultado) => resultado,
          (erro: unknown) => {
            throw new Error(`${codigo(erro) ?? "sem-codigo"} na função`);
          },
        )
        .finally(() => {
          encerrouB = true;
        });
      await ateQue(async () => encerrouB || (await estaEsperando(segura, pidB)), "função esperando trava");
      expect(encerrouB).toBe(false);
      await segura.query("COMMIT");

      const [staff, funcao] = await Promise.all([ladoA, ladoB]);
      expect(staff?.nome).toBe("Staff Trava");
      expect(["SEM_MUDANCA", "ATUALIZADO"]).toContain(funcao.rows[0]?.resultado);
    } finally {
      await segura.query("ROLLBACK").catch(() => undefined);
      await b.query("ROLLBACK").catch(() => undefined);
      await segura.end();
      await b.end();
      await pool.end();
    }
  }, 20_000);
});
