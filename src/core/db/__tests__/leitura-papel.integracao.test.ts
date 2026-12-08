import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client, Pool } from "pg";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

const SENHA = process.env.TESTE_SENHA_DO_APP;
const MOTIVO = !TEST_DATABASE_URL
  ? "pulado: sem TEST_DATABASE_URL (cluster de teste ausente)"
  : !SENHA
    ? "pulado: sem TESTE_SENHA_DO_APP"
    : "";

// Login de verdade no papel app_eventos_leitura, com a senha que o banco:teste grava.
// A URL parte da TEST_DATABASE_URL e só troca usuário e senha: o host continua o do cluster de teste.
describe.skipIf(MOTIVO !== "")(MOTIVO || "login de app_eventos_leitura", () => {
  let banco: BancoDeTeste;
  let pool: Pool | undefined;

  beforeAll(async () => {
    if (!TEST_DATABASE_URL || !SENHA) return;
    banco = await criarBancoDeTeste();
    await darLogin(TEST_DATABASE_URL, SENHA);
    await tirarSomenteLeitura(TEST_DATABASE_URL);
    pool = new Pool({ connectionString: urlDeLeitura(urlDoBanco(banco), SENHA), max: 2, application_name: "eventos-teste-leitura" });
    pool.on("error", () => undefined);
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
    await banco?.encerrar();
  });

  it("lê core.polo, recebe 42501 em core.usuario.telefone e não insere", async () => {
    if (!pool) throw new Error("pool de leitura ausente");
    const quem = await pool.query<{ current_user: string; session_user: string }>("select current_user, session_user");
    const currentUser = quem.rows[0]?.current_user ?? "";
    const sessionUser = quem.rows[0]?.session_user ?? "";
    // eslint-disable-next-line no-console
    console.log(`current_user=${currentUser} session_user=${sessionUser}`);

    const codigoPolo = await codigoDaFalha(pool, "select id from core.polo");
    const codigoTelefone = await codigoDaFalha(pool, "select telefone from core.usuario");
    const codigoInsert = await codigoDaFalha(pool, "insert into core.polo (codigo, nome) values ('prova', 'prova')");
    // eslint-disable-next-line no-console
    console.log(`polo=${codigoPolo ?? "ok"} telefone=${codigoTelefone} insert=${codigoInsert}`);

    expect(currentUser).toBe("app_eventos_leitura");
    expect(sessionUser).toBe("app_eventos_leitura");
    expect(codigoPolo).toBeUndefined();
    expect(codigoTelefone).toBe("42501");
    expect(codigoInsert).toBe("25006");
  });
});

function urlDoBanco(banco: BancoDeTeste): string {
  const cliente = (banco.db as unknown as { $client: Pool }).$client;
  const url = cliente.options.connectionString;
  if (!url) throw new Error("o banco de teste não expõe a URL");
  return url;
}

function urlDeLeitura(base: string, senha: string): string {
  const url = new URL(base);
  const host = url.hostname;
  url.username = "app_eventos_leitura";
  url.password = senha;
  if (url.hostname !== host) throw new Error("a URL de leitura mudou de host");
  return url.toString();
}


async function tirarSomenteLeitura(urlAdmin: string): Promise<void> {
  const admin = new Client({ connectionString: urlAdmin });
  await admin.connect();
  try {
    await admin.query("ALTER ROLE app_eventos_leitura RESET default_transaction_read_only");
  } finally {
    await admin.end();
  }
}

async function darLogin(urlAdmin: string, senha: string): Promise<void> {
  const admin = new Client({ connectionString: urlAdmin });
  await admin.connect();
  try {
    const gerado = await admin.query<{ sql: string }>(
      "select format('ALTER ROLE %I WITH LOGIN PASSWORD %L', $1::text, $2::text) as sql",
      ["app_eventos_leitura", senha],
    );
    const comando = gerado.rows[0]?.sql;
    if (!comando) throw new Error("não foi possível dar LOGIN ao app_eventos_leitura");
    await admin.query(comando);
  } catch (erro: unknown) {
    if (erro instanceof Error && erro.message === "não foi possível dar LOGIN ao app_eventos_leitura") throw erro;
    throw new Error("não foi possível dar LOGIN ao app_eventos_leitura");
  } finally {
    await admin.end();
  }
}

async function codigoDaFalha(pool: Pool, sql: string): Promise<string | undefined> {
  try {
    await pool.query(sql);
    return undefined;
  } catch (erro: unknown) {
    return codigo(erro);
  }
}

function codigo(erro: unknown): string {
  let atual: unknown = erro;
  for (let i = 0; i < 6 && atual && typeof atual === "object"; i += 1) {
    if ("code" in atual && typeof atual.code === "string") return atual.code;
    atual = "cause" in atual ? atual.cause : undefined;
  }
  return "";
}
