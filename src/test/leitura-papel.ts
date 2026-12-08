import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";

import { type Db, schema } from "@/core/db/database";

// Db de leitura no banco descartável do teste, no papel app_eventos_leitura.
// O bancoParaLeitura de produção abre DATABASE_URL_LEITURA; aqui o banco muda a cada teste,
// então o papel entra com SET ROLE na mesma conexão (grants e RLS valem; o dono não).
// options=-c role= na URL de produção é recusado por urls.ts, e não dá para usar isso no helper.

type DbComCliente = Db & { $client: Pool };

const cache = new WeakMap<Db, Db>();

function clienteDe(db: Db): Pool {
  return (db as DbComCliente).$client;
}

export function comoLeitura(db: Db): Db {
  const guardado = cache.get(db);
  if (guardado) return guardado;
  const opcoes: PoolConfig = { ...clienteDe(db).options };
  const pool = new Pool({
    ...opcoes,
    options: "-c role=app_eventos_leitura -c default_transaction_read_only=on -c statement_timeout=15s",
    application_name: "eventos-teste-leitura",
    max: 3,
  });
  pool.on("error", () => undefined);
  const leitura = drizzle({ client: pool, schema });
  cache.set(db, leitura);
  return leitura;
}

export async function encerrarLeitura(db: Db): Promise<void> {
  const leitura = cache.get(db);
  if (!leitura) return;
  await clienteDe(leitura).end();
  cache.delete(db);
}
