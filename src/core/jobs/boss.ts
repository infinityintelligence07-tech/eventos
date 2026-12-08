import { PgBoss } from "pg-boss";

import { VAGAS } from "@/core/db/vagas";
import { entradaDoProcesso, urlsDoBanco } from "@/core/db/urls";

export function createJobQueue(): PgBoss {
  const urls = urlsDoBanco(entradaDoProcesso());
  return new PgBoss({
    connectionString: urls.worker?.url ?? urls.geral.url,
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
