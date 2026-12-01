import { modoLocal } from "@/core/ambiente";
import { config } from "@/core/config";

import { criarDb } from "./database";
import { VAGAS, VAGAS_NO_BANCO_LOCAL } from "./vagas";

export type { Db } from "./database";

// No modo local este pool atende leitura e escrita; em produção, só o que não é tela nem ação do time (vagas.ts).
export const { db, pool } = criarDb(config.DATABASE_URL, "eventos-web", { max: modoLocal() ? VAGAS_NO_BANCO_LOCAL : VAGAS.ambiente });

/**
 * Conexão da sincronização de turmas: o papel app_eventos_worker (0009), quando WORKER_DATABASE_URL existe.
 * Sem ela, usa a mesma conexão do app (banco local e testes). O pool só conecta quando é usado.
 */
export const worker = config.WORKER_DATABASE_URL ? criarDb(config.WORKER_DATABASE_URL, "eventos-worker", { max: VAGAS.worker }) : { db, pool };
