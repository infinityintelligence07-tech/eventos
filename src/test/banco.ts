import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { migrate } from "drizzle-orm/node-postgres/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, Pool, type PoolClient, type QueryResult } from "pg";

import { criarDb, type Db, schema } from "@/core/db/database";

import { lerCredenciaisLocais, temArquivoDeCredenciais, urlLocal } from "./credenciais-locais";

// Banco descartável para testes de integração: estrutura do GH (fixture) + migrations do Eventos + proposta de
// papéis do GH, na mesma ordem do iam-pessoas. Só roda com TEST_DATABASE_URL (usuário que pode criar banco).
// TEST_DATABASE_URL=local usa o Postgres do banco:local, com a senha guardada em .banco-local/ (não aparece).
// A URL do app_eventos no CI (TEST_APP_EVENTOS_URL) não substitui esse arquivo.

function resolverUrlDeTeste(valor: string | undefined): string | undefined {
  if (valor !== "local") return valor;
  const credenciais = temArquivoDeCredenciais() ? lerCredenciaisLocais() : null;
  if (!credenciais?.postgres) throw new Error("TEST_DATABASE_URL=local: rode antes `npm run banco:local` (gera .banco-local/credenciais.json).");
  return urlLocal("postgres", credenciais.postgres, "postgres");
}

export const TEST_DATABASE_URL = resolverUrlDeTeste(process.env.TEST_DATABASE_URL);

const FIXTURE = path.resolve(import.meta.dirname, "fixtures/gh-schema.sql");
const PRECHECK_DO_SEED = path.resolve(import.meta.dirname, "fixtures/precheck-do-seed.sql");
const MIGRATIONS = path.resolve(import.meta.dirname, "../core/db/migrations");
const PROPOSTA_DO_GH = path.resolve(import.meta.dirname, "../../docs/gh-proposta-papeis-do-eventos.sql");
const NASCIMENTO_E_FOTO = path.resolve(import.meta.dirname, "fixtures/meu-nascimento-e-foto.sql");

export type PapelDoApp = "app_eventos" | "app_eventos_leitura" | "app_eventos_copia" | "app_eventos_worker";

export type BancoDeTeste = {
  db: Db;
  sql: (texto: string, params?: unknown[]) => Promise<unknown[]>;
  /** Roda como o papel (SET LOCAL ROLE numa transação desfeita no fim): exercita grants e RLS de verdade. */
  comoPapel: (papel: PapelDoApp, texto: string, params?: unknown[]) => Promise<unknown[]>;
  /** Conexão Drizzle com o papel fixado na sessão (SET ROLE ao conectar): roda código de verdade com os grants dele. */
  dbComoPapel: (papel: PapelDoApp, max?: number) => { db: Db; pool: Pool; encerrar: () => Promise<void>; instrumentar: (atrasoMs?: number) => { intervalos: IntervaloDeConsulta[]; parar: () => void } };
  removerFuncaoDeNascimento: () => Promise<void>;
  aclDaFuncaoDeNascimento: () => Promise<string>;
  /** Mesma conexão do pool, do connect ao release. */
  comConexao: <T>(trabalho: (cliente: PoolClient) => Promise<T>) => Promise<T>;
  /** Recria core.meu_nascimento_e_foto() depois de um teste que a remove. */
  reaplicarNascimentoEFoto: () => Promise<void>;
  /** Envolve query e connect. `atrasoMs` simula a ida até o banco (115 ms na VPS). */
  instrumentar: (atrasoMs?: number) => { intervalos: IntervaloDeConsulta[]; parar: () => void };
  encerrar: () => Promise<void>;
};

export type IntervaloDeConsulta = { texto: string; inicio: number; fim: number };

/** Aplica a função do GH só no banco de teste. O papel app_eventos_leitura já veio da migration 0005. */
/** GRANT e política mínimos em core/sensivel para a função da 0030. Não é o arquivo do GH. */
export async function aplicarPrecheckDoSeedDeTeste(connectionString: string): Promise<void> {
  const cliente = new Client({ connectionString });
  await cliente.connect();
  try {
    await cliente.query(readFileSync(PRECHECK_DO_SEED, "utf8"));
  } finally {
    await cliente.end();
  }
}

export async function aplicarNascimentoEFotoDeTeste(connectionString: string): Promise<void> {
  const cliente = new Client({ connectionString });
  await cliente.connect();
  try {
    await cliente.query(readFileSync(NASCIMENTO_E_FOTO, "utf8"));
  } finally {
    await cliente.end();
  }
}

/**
 * Num banco vazio: estrutura do GH (fixture), migrations do Eventos e a proposta de acesso do GH aos papéis do
 * Eventos (perfis, grants e políticas no core). Usado também por `npm run banco:local`.
 */
export async function aplicarEstrutura(connectionString: string, db: Db): Promise<void> {
  const carga = new Client({ connectionString });
  await carga.connect();
  await carga.query(readFileSync(FIXTURE, "utf8"));
  await carga.end();

  await migrate(db, {
    migrationsFolder: MIGRATIONS,
    migrationsSchema: "drizzle",
    migrationsTable: "__drizzle_migrations_eventos",
  });

  const proposta = new Client({ connectionString });
  await proposta.connect();
  await proposta.query(readFileSync(PROPOSTA_DO_GH, "utf8"));
  await proposta.end();
}

function instrumentarPool(alvo: Pool, atrasoMs = 0): { intervalos: IntervaloDeConsulta[]; parar: () => void } {
  const intervalos: IntervaloDeConsulta[] = [];
  const connectDoPool = alvo.connect.bind(alvo);
  const originais = new Map<PoolClient, PoolClient["query"]>();
  const textoDe = (consulta: unknown): string => {
    if (typeof consulta === "string") return consulta;
    if (consulta && typeof consulta === "object" && "text" in consulta && typeof consulta.text === "string") return consulta.text;
    return "";
  };
  const embrulhar = (cliente: PoolClient): PoolClient => {
    if (originais.has(cliente)) return cliente;
    const queryOriginal = cliente.query.bind(cliente);
    originais.set(cliente, cliente.query);
    cliente.query = ((consulta: unknown, valores?: unknown, callback?: unknown) => {
      const texto = textoDe(consulta);
      const inicio = performance.now();
      const anotar = () => intervalos.push({ texto, inicio, fim: performance.now() });
      const disparar = () => {
        if (typeof callback === "function") {
          queryOriginal(
            consulta as never,
            valores as never,
            ((erro: Error, resultado: QueryResult) => {
              anotar();
              callback(erro, resultado);
            }) as never,
          );
          return undefined;
        }
        const pedido = queryOriginal(consulta as never, valores as never) as Promise<QueryResult>;
        return pedido.then(
          (resultado) => {
            anotar();
            return resultado;
          },
          (erro: unknown) => {
            anotar();
            throw erro;
          },
        );
      };
      if (atrasoMs <= 0) return disparar();
      if (typeof callback === "function") {
        setTimeout(disparar, atrasoMs);
        return undefined;
      }
      return new Promise((resolver) => setTimeout(resolver, atrasoMs)).then(disparar);
    }) as PoolClient["query"];
    return cliente;
  };
  alvo.connect = ((callback?: unknown) => {
    if (typeof callback === "function") {
      return connectDoPool((erro, cliente) => {
        if (cliente) embrulhar(cliente);
        (callback as (erro: Error | undefined, cliente: PoolClient | undefined) => void)(erro, cliente);
      });
    }
    return connectDoPool().then((cliente) => embrulhar(cliente));
  }) as typeof alvo.connect;
  return {
    intervalos,
    parar: () => {
      alvo.connect = connectDoPool;
      for (const [cliente, query] of originais) cliente.query = query;
      originais.clear();
    },
  };
}

export async function criarBancoDeTeste(): Promise<BancoDeTeste> {
  if (!TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL não definida");

  const nome = `eventos_teste_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const admin = new Client({ connectionString: TEST_DATABASE_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${nome}`);
  await admin.end();

  const url = new URL(TEST_DATABASE_URL);
  url.pathname = `/${nome}`;

  const { db, pool } = criarDb(url.toString(), "eventos-teste");
  await aplicarEstrutura(url.toString(), db);
  await aplicarNascimentoEFotoDeTeste(url.toString());
  await aplicarPrecheckDoSeedDeTeste(url.toString());

  return {
    db,
    sql: async (texto, params = []) => (await pool.query(texto, params)).rows,
    comoPapel: async (papel, texto, params = []) => {
      const cliente = await pool.connect();
      try {
        await cliente.query("BEGIN");
        await cliente.query(`SET LOCAL ROLE ${papel}`);
        return (await cliente.query(texto, params)).rows;
      } finally {
        await cliente.query("ROLLBACK");
        cliente.release();
      }
    },
    dbComoPapel: (papel, max = 2) => {
      const doPapel = new Pool({ connectionString: url.toString(), options: `-c role=${papel}`, max });
      return {
        db: drizzle({ client: doPapel, schema }),
        pool: doPapel,
        encerrar: () => doPapel.end(),
        instrumentar: (atrasoMs = 0) => instrumentarPool(doPapel, atrasoMs),
      };
    },
    removerFuncaoDeNascimento: async () => {
      await pool.query("drop function if exists core.meu_nascimento_e_foto()");
    },
    aclDaFuncaoDeNascimento: async () => {
      const lido = await pool.query<{ acl: string }>(
        "select coalesce(p.proacl::text, '') as acl from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace where n.nspname = 'core' and p.proname = 'meu_nascimento_e_foto'",
      );
      return lido.rows[0]?.acl ?? "";
    },
    comConexao: async (trabalho) => {
      const cliente = await pool.connect();
      try {
        return await trabalho(cliente);
      } finally {
        cliente.release();
      }
    },
    reaplicarNascimentoEFoto: () => aplicarNascimentoEFotoDeTeste(url.toString()),
    instrumentar: (atrasoMs = 0) => instrumentarPool(pool, atrasoMs),
    encerrar: async () => {
      await pool.end();
      const limpeza = new Client({ connectionString: TEST_DATABASE_URL });
      await limpeza.connect();
      await limpeza.query(`DROP DATABASE IF EXISTS ${nome} WITH (FORCE)`);
      await limpeza.end();
    },
  };
}

/**
 * Devolve ao banco de teste as funções que a migration 0021 apagou (Pai / mãe, cargo do evento; Trainee de líder;
 * Palco...) e a linha de Pai / mãe na regra do Confronto, rodando o `.down.sql` dela. Os testes do cargo do evento e
 * da fila do Confronto usam essas funções como exemplo: as regras continuam no código, só não há mais função de
 * produção que as use.
 */
export async function desfazerFuncoesDa0021(banco: Pick<BancoDeTeste, "sql">): Promise<void> {
  await banco.sql(`BEGIN;\n${readFileSync(path.join(MIGRATIONS, "0021_funcoes-da-escala.down.sql"), "utf8")}\n;COMMIT;`);
  // A 0029 já semeou a lista com as funções de depois da 0021. O desfazer troca o catálogo;
  // a lista volta a ser "toda função ativa, TREINADOR só no ASM", sem criar habilitação nova.
  await banco.sql(`
    UPDATE eventos.tipo_evento t
       SET funcoes_habilitadas = (
         SELECT coalesce(array_agg(f.codigo ORDER BY f.codigo), '{}')
           FROM eventos.funcao f
          WHERE f.ativo AND (f.codigo <> 'TREINADOR' OR t.sigla = 'ASM')
       )
     WHERE t.ativo
  `);
}
