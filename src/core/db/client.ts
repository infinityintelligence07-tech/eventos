import { modoComEntrarComo } from "@/core/ambiente";

import { criarDb } from "./database";
import { entradaDoProcesso, urlsDoBanco } from "./urls";
import { VAGAS, VAGAS_NO_BANCO_LOCAL } from "./vagas";

export type { Db } from "./database";

const urls = urlsDoBanco(entradaDoProcesso());

// No modo local e no ambiente de teste (banco próprio, sem pooler) este pool atende saúde, versão e a escrita;
// em produção, só o que não é tela nem ação do time (vagas.ts). A tela usa o pool de DATABASE_URL_LEITURA.
export const { db, pool } = criarDb(urls.geral.url, "eventos-web", { max: modoComEntrarComo() ? VAGAS_NO_BANCO_LOCAL : VAGAS.ambiente });

/**
 * Conexão da sincronização de turmas: o papel app_eventos_worker (0009), quando WORKER_DATABASE_URL existe.
 * Sem ela, usa a mesma conexão do app (banco local e testes). O pool só conecta quando é usado.
 */
export const worker = urls.worker ? criarDb(urls.worker.url, "eventos-worker", { max: VAGAS.worker }) : { db, pool };
