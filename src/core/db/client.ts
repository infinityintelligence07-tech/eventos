import { modoComEntrarComo } from "@/core/ambiente";
import { config } from "@/core/config";

import { criarDb } from "./database";
import { VAGAS, VAGAS_NO_BANCO_LOCAL } from "./vagas";

export type { Db } from "./database";

// No modo local e no ambiente de teste (banco próprio, sem pooler) este pool atende leitura e escrita; em produção, só o que não é tela nem ação do time (vagas.ts).
export const { db, pool } = criarDb(config.DATABASE_URL, "eventos-web", { max: modoComEntrarComo() ? VAGAS_NO_BANCO_LOCAL : VAGAS.ambiente });

/**
 * Conexão dos jobs: papel app_eventos_worker (0009), quando WORKER_DATABASE_URL existe (porta 5432, LISTEN do pg-boss).
 * A sincronização de colaboradores chama eventos.sincronizar_colaborador por aqui e não escreve em core.*.
 * Sem a URL, usa a mesma conexão do app (banco local e testes). O pool só conecta quando é usado.
 */
export const worker = config.WORKER_DATABASE_URL ? criarDb(config.WORKER_DATABASE_URL, "eventos-worker", { max: VAGAS.worker }) : { db, pool };
