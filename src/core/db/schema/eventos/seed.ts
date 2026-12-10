// Manifesto do seed de demonstração (migrations 0030 e 0031). Só esta tabela entra no schema:
// o seed em si é script com `pg`, porque roda como app_eventos_seed.
// 0031: o seed completo também cria escala, hotel, carona, custos e disponibilidade, e ALTERA duas coisas em linha que
// já existia: o status da escala do evento (`evento`) e a confirmação do número de vagas (`escala_confirmada`). Nessas
// duas o manifesto guarda o valor de antes e o de depois, para a limpeza devolver o que havia.
import { sql } from "drizzle-orm";
import { check, jsonb, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";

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
    /** Só em `evento` e `escala_confirmada`: as colunas alteradas, como estavam antes do seed. */
    antes: jsonb("antes"),
    /** Só em `evento` e `escala_confirmada`: o que o seed gravou. A limpeza só devolve o `antes` se a linha ainda estiver assim. */
    depois: jsonb("depois"),
  },
  (t) => [
    primaryKey({ name: "seed_item_pkey", columns: [t.execucao, t.tabela, t.pk, t.pk2] }),
    check(
      "seed_item_tabela_check",
      sql`${t.tabela} IN ('convocacao','pedido_sdc','trecho_voo','hospedagem','quarto','quarto_ocupante','trilha_escala','mensagem','voo_previsto','escala','local','carona','solicitacao_custo','custo_item','deslocamento','enquete','enquete_evento','disponibilidade','evento','escala_confirmada')`,
    ),
    // Só vale para item vivo: o que já foi removido não precisa mais do antes e do depois (o down da 0031 apaga as colunas).
    check(
      "seed_item_alteracao_check",
      sql`${t.removidoEm} IS NOT NULL OR (${t.tabela} IN ('evento','escala_confirmada')) = (${t.antes} IS NOT NULL AND ${t.depois} IS NOT NULL)`,
    ),
  ],
);
