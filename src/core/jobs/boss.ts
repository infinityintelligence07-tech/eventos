import { PgBoss } from "pg-boss";

import { config } from "@/core/config";
import { VAGAS } from "@/core/db/vagas";

export function createJobQueue(): PgBoss {
  return new PgBoss({
    connectionString: config.WORKER_DATABASE_URL ?? config.DATABASE_URL,
    // Fila própria do Eventos; a do GH fica em pgboss_gh (ADR 0001).
    schema: "pgboss_eventos",
    createSchema: true,
    migrate: true,
    supervise: true,
    application_name: "eventos-worker",
    // Pooler do Supabase derruba conexões ociosas e tem poucas vagas (core/db/vagas.ts): pool pequeno + timeout.
    max: VAGAS.fila,
    connectionTimeoutMillis: 15_000,
  });
}
