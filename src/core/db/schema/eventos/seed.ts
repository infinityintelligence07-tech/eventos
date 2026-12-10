// Manifesto do seed de demonstração (migration 0030). Só esta tabela entra no schema:
// o seed em si é script com `pg`, porque roda como app_eventos_seed.
import { sql } from "drizzle-orm";
import { check, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { eventosSchema } from "./schemas";

export const seedItem = eventosSchema.table(
  "seed_item",
  {
    execucao: uuid("execucao").notNull(),
    tabela: text("tabela").notNull(),
    pk: uuid("pk").notNull(),
    pk2: uuid("pk2").notNull().default(sql`'00000000-0000-0000-0000-000000000000'`),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    removidoEm: timestamp("removido_em", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ name: "seed_item_pkey", columns: [t.execucao, t.tabela, t.pk, t.pk2] }),
    check("seed_item_tabela_check", sql`${t.tabela} IN ('convocacao','pedido_sdc','trecho_voo','hospedagem','quarto','quarto_ocupante','trilha_escala','mensagem','voo_previsto')`),
  ],
);
