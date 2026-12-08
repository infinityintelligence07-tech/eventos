// npm run sync:colaboradores
// Roda a sincronização dos colaboradores do IAM Control uma vez, sem a fila, e registra o resumo no log.
// A escrita é a chamada eventos.sincronizar_colaborador no pool do worker. Sem SQL próprio em core.* nem em pessoa_*.
import { worker } from "@/core/db/client";
import { conferirPapelNoBootDoWorker } from "@/core/db/papel-da-sessao";
import { logger } from "@/core/logging";

import { executarSincronizacaoDeColaboradores } from "./sincronizar-colaboradores-job";

try {
  await conferirPapelNoBootDoWorker();
  await executarSincronizacaoDeColaboradores();
} catch (cause: unknown) {
  logger.error({ erro: cause instanceof Error ? cause.message : String(cause) }, "sincronização de colaboradores falhou");
  process.exitCode = 1;
} finally {
  await worker.pool.end();
}
