import { sql } from "drizzle-orm";
import { check, index, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";

import { usuario } from "../core";
import { acessoSdc } from "./acesso-sdc";
import { evento } from "./evento";
import { eventosSchema } from "./schemas";

// Avisos dentro do sistema (docs/07 §4.13): o sino do time e o da agência. Um aviso é gravado uma vez, para um público
// (o time, a líder, os dois ou a agência); quem leu fica em aviso_lido, por pessoa. `chave` impede o mesmo aviso de sair
// duas vezes (o mesmo lembrete de prazo, a mesma aprovação). Não é histórico: o que aconteceu continua em registro_acao,
// e os avisos antigos são apagados depois de 90 dias.
export const aviso = eventosSchema.table(
  "aviso",
  {
    id: uuid("id").default(sql`public.uuid_v7()`).primaryKey(),
    tipo: text("tipo").notNull(),
    audiencia: text("audiencia").notNull(),
    eventoId: uuid("evento_id").references(() => evento.id, { onDelete: "restrict" }),
    titulo: text("titulo").notNull(),
    detalhe: text("detalhe").notNull(),
    // Caminho dentro do sistema ("/eventos/…/escala"): para onde o aviso leva.
    href: text("href").notNull(),
    chave: text("chave").notNull(),
    // Quem fez a ação não recebe o aviso dela.
    autorUsuarioId: uuid("autor_usuario_id").references(() => usuario.id, { onDelete: "set null" }),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("aviso_chave_unique").on(table.chave),
    index("aviso_audiencia_idx").on(table.audiencia, table.criadoEm),
    index("aviso_evento_idx").on(table.eventoId),
    index("aviso_autor_idx").on(table.autorUsuarioId),
    check(
      "aviso_tipo_check",
      sql`${table.tipo} IN ('TRILHA_LIBERADA', 'PRAZO_DE_ENVIO', 'TRILHA_ENVIADA', 'PRAZO_DE_APROVACAO', 'TRILHA_NAO_APROVADA', 'TRILHA_APROVADA', 'PEDIDOS_LIBERADOS', 'IMPEDIMENTO', 'EVENTO_CONCLUIDO', 'TRILHA_REABERTA', 'PEDIDO_PARA_REVISAR', 'DATA_DO_EVENTO_MUDOU', 'EVENTO_CANCELADO', 'PEDIDO_ALTERADO', 'PEDIDO_CANCELADO')`,
    ),
    check("aviso_audiencia_check", sql`${table.audiencia} IN ('TIME', 'LIDER', 'TIME_E_LIDER', 'AGENCIA')`),
    check("aviso_textos_check", sql`length(${table.titulo}) BETWEEN 3 AND 200 AND length(${table.detalhe}) <= 600 AND length(${table.chave}) BETWEEN 3 AND 200`),
    check("aviso_href_check", sql`${table.href} ~ '^/[^/]' AND length(${table.href}) <= 300`),
  ],
);

// Quem já leu o aviso: alguém do time (usuario_id) ou alguém da agência (acesso_sdc_id), nunca os dois.
export const avisoLido = eventosSchema.table(
  "aviso_lido",
  {
    avisoId: uuid("aviso_id")
      .notNull()
      .references(() => aviso.id, { onDelete: "cascade" }),
    usuarioId: uuid("usuario_id").references(() => usuario.id, { onDelete: "cascade" }),
    acessoSdcId: uuid("acesso_sdc_id").references(() => acessoSdc.id, { onDelete: "cascade" }),
    lidoEm: timestamp("lido_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("aviso_lido_usuario_unique").on(table.avisoId, table.usuarioId),
    unique("aviso_lido_acesso_sdc_unique").on(table.avisoId, table.acessoSdcId),
    index("aviso_lido_usuario_idx").on(table.usuarioId),
    index("aviso_lido_acesso_sdc_idx").on(table.acessoSdcId),
    check("aviso_lido_quem_check", sql`(${table.usuarioId} IS NULL) <> (${table.acessoSdcId} IS NULL)`),
  ],
);
