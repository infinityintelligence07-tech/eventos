import { eq, sql } from "drizzle-orm";

import type { Executor } from "@/core/db/database";
import { tipoEvento } from "@/core/db/schema/eventos";

/**
 * Trava da lista do tipo na transação.
 * FOR SHARE em tipo_evento exige privilégio de UPDATE na tabela. O app e o worker não têm:
 * o UPDATE é só da coluna funcoes_habilitadas, e o worker só lê o tipo. A trava consultiva
 * serializa quem grava a lista com quem adiciona vaga ou recalcula, sem privilégio novo.
 */
export const ESPACO_DA_TRAVA_DA_LISTA = 130013;

export async function travarListaDoTipo(executor: Executor, tipoEventoId: string): Promise<void> {
  await executor.execute(sql`select pg_advisory_xact_lock(${ESPACO_DA_TRAVA_DA_LISTA}, hashtext(${tipoEventoId}::text))`);
}

/** Lê a lista depois da trava. Quem está gravando o desligamento segura a mesma trava. */
export async function funcoesHabilitadasTravadas(executor: Executor, tipoEventoId: string | null): Promise<string[]> {
  if (!tipoEventoId) return [];
  await travarListaDoTipo(executor, tipoEventoId);
  const [tipo] = await executor
    .select({ funcoesHabilitadas: tipoEvento.funcoesHabilitadas })
    .from(tipoEvento)
    .where(eq(tipoEvento.id, tipoEventoId));
  return tipo?.funcoesHabilitadas ?? [];
}
