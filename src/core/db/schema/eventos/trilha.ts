import { sql } from "drizzle-orm";
import { check, index, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

import { usuario } from "../core";
import { evento } from "./evento";
import { eventosSchema } from "./schemas";

// Trilhas da escala (docs/07 §4.9): o evento tem até duas, COM_VOO (quem vai de avião) e SEM_VOO (os demais), cada
// uma enviada e aprovada com os seus prazos. As datas dos marcos não ficam aqui: são contadas do começo do evento, com
// os dias de eventos.configuracao. Evento sem linha de trilha está com as duas EM_MONTAGEM; Masterclass não tem trilha.
export const trilhaEscala = eventosSchema.table(
  "trilha_escala",
  {
    id: uuid("id").default(sql`public.uuid_v7()`).primaryKey(),
    eventoId: uuid("evento_id")
      .notNull()
      .references(() => evento.id, { onDelete: "cascade" }),
    tipo: text("tipo").notNull(),
    status: text("status").notNull().default("EM_MONTAGEM"),
    // O último envio para aprovação; o histórico (registro_acao, TRILHA_ESCALA) guarda todos, com o prazo de cada um.
    enviadaEm: timestamp("enviada_em", { withTimezone: true }),
    enviadaPor: uuid("enviada_por").references(() => usuario.id, { onDelete: "set null" }),
    aprovadaEm: timestamp("aprovada_em", { withTimezone: true }),
    aprovadaPor: uuid("aprovada_por").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("trilha_escala_evento_tipo_unique").on(table.eventoId, table.tipo),
    index("trilha_escala_status_idx").on(table.status),
    index("trilha_escala_enviada_por_idx").on(table.enviadaPor),
    index("trilha_escala_aprovada_por_idx").on(table.aprovadaPor),
    check("trilha_escala_tipo_check", sql`${table.tipo} IN ('COM_VOO', 'SEM_VOO')`),
    check("trilha_escala_status_check", sql`${table.status} IN ('EM_MONTAGEM', 'AGUARDANDO_APROVACAO', 'DEVOLVIDA', 'APROVADA')`),
    check("trilha_escala_aprovacao_check", sql`(${table.status} = 'APROVADA') = (${table.aprovadaEm} IS NOT NULL)`),
  ],
);
