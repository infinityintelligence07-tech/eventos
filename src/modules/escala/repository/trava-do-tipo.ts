import { and, eq, isNull, sql } from "drizzle-orm";

import type { Db } from "@/core/db/database";
import { evento, tipoEvento } from "@/core/db/schema/eventos";

/**
 * Trava da lista do tipo na transação.
 * FOR SHARE em tipo_evento exige privilégio de UPDATE na tabela. O app e o worker não têm:
 * o UPDATE é só da coluna funcoes_habilitadas, e o worker só lê o tipo. A trava consultiva
 * serializa quem grava a lista com quem adiciona vaga, recalcula ou salva o resumo.
 *
 * O handle é o da transação do Drizzle (ou o savepoint). O `db` solto não entra: a trava
 * tem de viver até o commit de quem chamou.
 */
export type Transacao = Parameters<Parameters<Db["transaction"]>[0]>[0];

export const ESPACO_DA_TRAVA_DA_LISTA = 130013;

const TENTATIVAS_SE_O_TIPO_MUDAR = 4;

/** O tipo do evento mudou entre a leitura solta e o FOR UPDATE. O savepoint foi desfeito. */
export class TipoDoEventoMudou extends Error {
  constructor() {
    super("O tipo deste evento mudou. Recarregue a página e tente de novo.");
    this.name = "TipoDoEventoMudou";
  }
}

export async function travarListaDoTipo(tx: Transacao, tipoEventoId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${ESPACO_DA_TRAVA_DA_LISTA}, hashtext(${tipoEventoId}::text))`);
}

async function lerFuncoesHabilitadas(tx: Transacao, tipoEventoId: string | null): Promise<string[]> {
  if (!tipoEventoId) return [];
  const [tipo] = await tx
    .select({ funcoesHabilitadas: tipoEvento.funcoesHabilitadas })
    .from(tipoEvento)
    .where(eq(tipoEvento.id, tipoEventoId));
  return tipo?.funcoesHabilitadas ?? [];
}

export type EventoComListaTravada = {
  tipoEventoId: string | null;
  funcoesHabilitadas: string[];
};

/**
 * Ordem única: lê o tipo sem travar, toma o advisory e só então faz FOR UPDATE no evento.
 * Se o tipo mudou, o savepoint desfaz as duas travas e a leitura recomeça.
 * As travas sobem para a transação de quem chamou quando o savepoint confirma.
 */
export async function travarEventoNaOrdem(tx: Transacao, eventoId: string): Promise<EventoComListaTravada | null> {
  for (let tentativa = 0; tentativa < TENTATIVAS_SE_O_TIPO_MUDAR; tentativa++) {
    const [lido] = await tx
      .select({ tipoEventoId: evento.tipoEventoId })
      .from(evento)
      .where(and(eq(evento.id, eventoId), isNull(evento.deletedAt)));
    if (!lido) return null;
    try {
      return await tx.transaction(async (savepoint) => {
        if (lido.tipoEventoId) await travarListaDoTipo(savepoint, lido.tipoEventoId);
        const [travado] = await savepoint
          .select({ tipoEventoId: evento.tipoEventoId })
          .from(evento)
          .where(and(eq(evento.id, eventoId), isNull(evento.deletedAt)))
          .for("update");
        if (!travado) return null;
        if (travado.tipoEventoId !== lido.tipoEventoId) throw new TipoDoEventoMudou();
        return { tipoEventoId: travado.tipoEventoId, funcoesHabilitadas: await lerFuncoesHabilitadas(savepoint, travado.tipoEventoId) };
      });
    } catch (erro: unknown) {
      if (erro instanceof TipoDoEventoMudou) continue;
      throw erro;
    }
  }
  throw new TipoDoEventoMudou();
}
