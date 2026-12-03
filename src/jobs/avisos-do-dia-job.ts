import type { Job, PgBoss, Queue } from "pg-boss";

import { worker } from "@/core/db/client";
import { logger, withCorrelationId } from "@/core/logging";

import { gerarAvisosDoDia } from "./avisos-do-dia";
import { garantirFila } from "./fila";

export const AVISOS_DO_DIA_JOB = "avisos-do-dia";
/** Todo dia às 6h (horário de Brasília): os avisos de prazo estão no sino quando o time começa o dia. */
export const AVISOS_DO_DIA_CRON = "0 6 * * *";

const OPCOES = {
  policy: "exclusive",
  expireInSeconds: 600,
  retryLimit: 3,
  retryDelay: 300,
  retryBackoff: true,
  retentionSeconds: 7 * 24 * 3600,
  deleteAfterSeconds: 7 * 24 * 3600,
} satisfies Omit<Queue, "name">;

async function handle(job: Job<object>): Promise<void> {
  await withCorrelationId(job.id, async () => {
    const resumo = await gerarAvisosDoDia(worker.db, new Date());
    logger.info({ componente: "avisos-do-dia", ...resumo }, "avisos do dia gerados");
  });
}

export async function registrarAvisosDoDia(boss: PgBoss): Promise<void> {
  await garantirFila(boss, AVISOS_DO_DIA_JOB, OPCOES);
  await boss.schedule(AVISOS_DO_DIA_JOB, AVISOS_DO_DIA_CRON, null, { tz: "America/Sao_Paulo" });
  await boss.work<object>(AVISOS_DO_DIA_JOB, { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) await handle(job);
  });
}
