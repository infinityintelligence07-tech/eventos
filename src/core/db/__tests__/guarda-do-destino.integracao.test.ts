import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lerProducao } from "../../../../scripts/banco-local/copiar-producao";
import { identificadorDoCluster } from "../../../../scripts/banco-local/guarda-do-servidor";
import { montarBanco, type OpcoesDoBanco } from "../../../../scripts/banco-local/montar";

const PORTA = 55441;
const SENHA = "guarda-ficticia-local";
const SENHA_APP = "app-ficticio-local-1";
const PASTA = "/tmp/pg-guarda-destino";
const DADOS = path.join(PASTA, "dados");
const SOCKET = path.join(PASTA, "socket");

function pastasDoPostgres(): string[] {
  const pastas: string[] = [];
  if (process.env.PG_BIN) pastas.push(process.env.PG_BIN);
  const raiz = "/usr/lib/postgresql";
  if (existsSync(raiz)) {
    const versoes = readdirSync(raiz).filter((nome) => existsSync(path.join(raiz, nome, "bin"))).sort().reverse();
    for (const versao of versoes) pastas.push(path.join(raiz, versao, "bin"));
  }
  pastas.push("/usr/bin", "/usr/local/bin");
  return pastas;
}

function binario(nome: string): string {
  for (const pasta of pastasDoPostgres()) {
    const caminho = path.join(pasta, nome);
    if (existsSync(caminho)) return caminho;
  }
  const busca = spawnSync("find", ["/usr/lib/postgresql", "/usr/bin", "/usr/local/bin", "-name", nome, "-type", "f"], { encoding: "utf8" });
  const achado = busca.stdout.split("\n").map((linha) => linha.trim()).find((linha) => linha.endsWith(`/${nome}`));
  if (achado && existsSync(achado)) return achado;
  throw new Error(`Não achei ${nome}.`);
}

function url(banco = "postgres", host = "127.0.0.1"): string {
  return `postgresql://postgres:${SENHA}@${host}:${PORTA}/${banco}`;
}

async function sql<T extends Record<string, unknown>>(texto: string, banco = "postgres"): Promise<T[]> {
  const cliente = new Client({ connectionString: url(banco) });
  await cliente.connect();
  try {
    return (await cliente.query<T>(texto)).rows;
  } finally {
    await cliente.end();
  }
}

function opcoes(extra: Partial<OpcoesDoBanco> = {}): OpcoesDoBanco {
  return {
    nome: "eventos_teste",
    urlDoServidor: (banco = "postgres") => url(banco),
    marcador: "teste",
    senhaDoApp: SENHA_APP,
    urlOrigem: null,
    nomeDaOrigem: "ORIGEM_DATABASE_URL",
    semCopia: true,
    hostPermitido: null,
    ...extra,
  };
}

async function existe(nome: string): Promise<boolean> {
  const linhas = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM pg_database WHERE datname = '${nome}'`);
  return linhas[0]?.n === 1;
}

async function sentinela(banco: string): Promise<number | null> {
  try {
    const linhas = await sql<{ n: number }>("SELECT count(*)::int AS n FROM sentinela", banco);
    return linhas[0]?.n ?? null;
  } catch {
    return null;
  }
}

async function hashes(): Promise<string> {
  const linhas = await sql<{ rolname: string; segredo: string | null }>(
    "SELECT rolname, rolpassword AS segredo FROM pg_authid WHERE rolname IN ('app_eventos', 'app_eventos_leitura') ORDER BY 1",
  );
  return linhas.map((linha) => `${linha.rolname}:${linha.segredo ?? ""}`).join("|");
}

describe("guarda do destino num Postgres efêmero", () => {
  const initdb = binario("initdb");
  const pgCtl = binario("pg_ctl");

  beforeAll(() => {
    rmSync(PASTA, { recursive: true, force: true });
    mkdirSync(SOCKET, { recursive: true });
    writeFileSync(path.join(PASTA, "pw"), SENHA, { mode: 0o600 });
    const criado = spawnSync(initdb, ["-D", DADOS, "-U", "postgres", "--auth=scram-sha-256", `--pwfile=${path.join(PASTA, "pw")}`, "-E", "UTF8", "--no-locale"], {
      encoding: "utf8",
    });
    if (criado.status !== 0) throw new Error(`initdb do teste falhou.\n${criado.stdout}\n${criado.stderr}`);
    writeFileSync(
      path.join(DADOS, "postgresql.conf"),
      `listen_addresses = '127.0.0.1'\nport = ${PORTA}\nunix_socket_directories = '${SOCKET}'\n`,
      { flag: "a" },
    );
    const subiu = spawnSync(pgCtl, ["-D", DADOS, "-l", path.join(PASTA, "postgres.log"), "-w", "start"], { encoding: "utf8" });
    if (subiu.status !== 0) throw new Error(`pg_ctl do teste falhou.\n${subiu.stdout}\n${subiu.stderr}`);
  }, 60_000);

  afterAll(() => {
    spawnSync(pgCtl, ["-D", DADOS, "-m", "immediate", "stop"], { encoding: "utf8" });
    rmSync(PASTA, { recursive: true, force: true });
  });

  it("sem marcador do servidor e com 3D000 aborta antes de qualquer DDL", async () => {
    await expect(montarBanco(opcoes())).rejects.toThrow(/banco postgres/);
    expect(await existe("eventos_teste")).toBe(false);
    expect(await existe("eventos_teste_novo")).toBe(false);
  });

  it("sem marcador do servidor, com eventos_teste existente, aborta e preserva a sentinela", async () => {
    await sql("CREATE DATABASE eventos_teste");
    await sql("CREATE TABLE sentinela AS SELECT 1 AS x", "eventos_teste");
    await expect(montarBanco(opcoes())).rejects.toThrow(/banco postgres/);
    expect(await sentinela("eventos_teste")).toBe(1);
  });

  it("não troca a senha de app_eventos quando recusa", async () => {
    await sql("CREATE ROLE app_eventos LOGIN PASSWORD 'senha-app-antes-012345'");
    await sql("CREATE ROLE app_eventos_leitura LOGIN PASSWORD 'senha-leitura-antes-01'");
    const antes = await hashes();
    await expect(montarBanco(opcoes())).rejects.toThrow(/banco postgres/);
    expect(await hashes()).toBe(antes);
  });

  it("com papel supabase_admin aborta, mesmo com marcador do servidor", async () => {
    await sql("ALTER DATABASE postgres SET eventos.ambiente = 'teste'");
    await sql("CREATE ROLE supabase_admin NOLOGIN");
    await expect(montarBanco(opcoes())).rejects.toThrow(/Supabase/);
    expect(await sentinela("eventos_teste")).toBe(1);
    await sql("DROP ROLE supabase_admin");
  });

  it("ALTER ROLE SET e PGOPTIONS não falsificam o marcador do catálogo", async () => {
    await sql("ALTER ROLE postgres SET eventos.ambiente = 'teste'");
    process.env.PGOPTIONS = "-c eventos.ambiente=teste";
    process.env.PGUSER = "postgres";
    process.env.PGPORT = "1";
    await expect(montarBanco(opcoes())).rejects.toThrow(/catálogo/);
    expect(await sentinela("eventos_teste")).toBe(1);
    delete process.env.PGOPTIONS;
    delete process.env.PGUSER;
    delete process.env.PGPORT;
    await sql("ALTER ROLE postgres RESET eventos.ambiente");
  });

  it("localhost e 127.0.0.1 no mesmo banco são recusados", async () => {
    await expect(
      montarBanco(opcoes({ semCopia: false, urlOrigem: `postgresql://postgres:${SENHA}@localhost:${PORTA}/eventos_teste` })),
    ).rejects.toThrow(/mesmo banco/);
    expect(await sentinela("eventos_teste")).toBe(1);
  });

  it("origem com papel diferente de app_eventos_copia aborta antes das tabelas", async () => {
    await expect(lerProducao(url("postgres"), new Map())).rejects.toThrow(/app_eventos_copia/);
  });

  it("os dois lados do cluster devolvem o mesmo system_identifier", async () => {
    const um = new Client({ connectionString: url() });
    const outro = new Client({ connectionString: url("postgres", "127.0.0.1") });
    await um.connect();
    await outro.connect();
    try {
      const a = await identificadorDoCluster(um);
      const b = await identificadorDoCluster(outro, a.metodo);
      expect(a.metodo).toBe("sistema");
      expect(a.id).toBe(b.id);
    } finally {
      await um.end();
      await outro.end();
    }
  });

  it("banco criado durante a montagem não é apagado", async () => {
    await sql("DROP DATABASE eventos_teste WITH (FORCE)");
    const corrida = (async () => {
      for (let i = 0; i < 400; i++) {
        if (await existe("eventos_teste_novo")) {
          await sql("CREATE DATABASE eventos_teste");
          await sql("CREATE TABLE sentinela AS SELECT 1 AS x", "eventos_teste");
          return "criado";
        }
        await new Promise((resolver) => setTimeout(resolver, 25));
      }
      return "nao-criou";
    })();
    try {
      await expect(montarBanco(opcoes())).rejects.toThrow(/apareceu depois/);
    } finally {
      expect(await corrida).toBe("criado");
    }
    expect(await sentinela("eventos_teste")).toBe(1);
    expect(await existe("eventos_teste_novo")).toBe(false);
  }, 120_000);

  it("oid trocado aborta e preserva o banco novo", async () => {
    await sql("ALTER DATABASE eventos_teste SET eventos.ambiente = 'teste'");
    const antes = await sql<{ oid: string }>("SELECT oid::text AS oid FROM pg_database WHERE datname = 'eventos_teste'");
    const corrida = (async () => {
      for (let i = 0; i < 400; i++) {
        if (await existe("eventos_teste_novo")) {
          await sql("DROP DATABASE eventos_teste WITH (FORCE)");
          await sql("CREATE DATABASE eventos_teste");
          await sql("CREATE TABLE sentinela AS SELECT 2 AS x", "eventos_teste");
          return "trocado";
        }
        await new Promise((resolver) => setTimeout(resolver, 25));
      }
      return "nao-trocou";
    })();
    try {
      await expect(montarBanco(opcoes())).rejects.toThrow(/oid ou o marcador/);
    } finally {
      expect(await corrida).toBe("trocado");
    }
    const depois = await sql<{ oid: string }>("SELECT oid::text AS oid FROM pg_database WHERE datname = 'eventos_teste'");
    expect(depois[0]?.oid).not.toBe(antes[0]?.oid);
    expect(await sentinela("eventos_teste")).toBe(1);
  }, 120_000);

  it("com marcador do servidor segue e grava o marcador do banco novo", async () => {
    await sql("DROP DATABASE IF EXISTS eventos_teste WITH (FORCE)");
    await montarBanco(opcoes());
    const marcador = await sql<{ marcador: string | null }>(
      `SELECT (SELECT pg_catalog.substr(item, pg_catalog.length('eventos.ambiente=') + 1)
                 FROM pg_catalog.pg_db_role_setting configuracao, pg_catalog.unnest(configuracao.setconfig) item
                WHERE configuracao.setrole = 0 AND configuracao.setdatabase = d.oid
                  AND pg_catalog.starts_with(item, 'eventos.ambiente=') LIMIT 1) AS marcador
         FROM pg_database d WHERE datname = 'eventos_teste'`,
    );
    expect(marcador[0]?.marcador).toBe("teste");
  }, 120_000);
});
