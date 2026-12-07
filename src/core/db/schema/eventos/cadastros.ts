import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { eventosSchema } from "./schemas";

// Tipo de evento (IPR/ASM, CONF, MG, LIB, MC...) com a regra que gera as vagas.
// regra_vagas: { "funcoes": [{ "funcao": "STAFF_LIDER", "formula": "ceil(expectativa_publico * 0.5 / 25)" }, { "funcao": "DJ", "fixo": 1 }] }
export const tipoEvento = eventosSchema.table(
  "tipo_evento",
  {
    id: uuid("id").default(sql`public.uuid_v7()`).primaryKey(),
    sigla: text("sigla").notNull().unique(),
    nome: text("nome").notNull(),
    dias: integer("dias"),
    regraVagas: jsonb("regra_vagas").notNull().default(sql`'{}'::jsonb`),
    // Códigos de eventos.funcao que este tipo usa na geração automática (ADR 0013). Conjunto, sem FK.
    // Vazio até o seed: todo tipo ativo recebe as funções ativas; TREINADOR só no ASM.
    funcoesHabilitadas: text("funcoes_habilitadas").array().notNull().default(sql`'{}'::text[]`),
    ativo: boolean("ativo").notNull().default(true),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("tipo_evento_sigla_check", sql`${table.sigla} ~ '^[A-Z0-9_]{2,20}$'`),
    check("tipo_evento_dias_check", sql`${table.dias} IS NULL OR ${table.dias} > 0`),
    // Códigos de eventos.funcao, no máximo 80, sem nulo, sem vazio, sem duplicata e sem array 2D (ADR 0013).
    check(
      "tipo_evento_funcoes_habilitadas_check",
      sql`cardinality(${table.funcoesHabilitadas}) <= 80 AND (array_ndims(${table.funcoesHabilitadas}) IS NULL OR array_ndims(${table.funcoesHabilitadas}) = 1) AND array_position(${table.funcoesHabilitadas}, NULL) IS NULL AND array_position(${table.funcoesHabilitadas}, '') IS NULL AND array_to_string(${table.funcoesHabilitadas}, ',') ~ '^([A-Z0-9_]{2,30}(,[A-Z0-9_]{2,30})*)?$' AND array_to_string(${table.funcoesHabilitadas}, ',') !~ '(^|,)([A-Z0-9_]+),(.*,)?\\2(,|$)' AND strpos(array_to_string(${table.funcoesHabilitadas}, ''), ',') = 0`,
    ),
  ],
);

// Função que a pessoa exerce num evento (staff, staff líder, DJ, palco, pai/mãe...).
export const funcao = eventosSchema.table(
  "funcao",
  {
    id: uuid("id").default(sql`public.uuid_v7()`).primaryKey(),
    codigo: text("codigo").notNull().unique(),
    nome: text("nome").notNull(),
    ativo: boolean("ativo").notNull().default(true),
    // Cargo que só existe na escala do evento (Pai / mãe no Confronto): qualquer staff pode ocupar. Não é habilitação
    // da pessoa, então não entra em pessoa_funcao nem nas listas e filtros de funções de Pessoas.
    cargoDoEvento: boolean("cargo_do_evento").notNull().default(false),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [check("funcao_codigo_check", sql`${table.codigo} ~ '^[A-Z0-9_]{2,30}$'`)],
);

// Local do evento ou hotel, cadastrado uma vez e reaproveitado.
export const local = eventosSchema.table(
  "local",
  {
    id: uuid("id").default(sql`public.uuid_v7()`).primaryKey(),
    nome: text("nome").notNull(),
    tipo: text("tipo").notNull().default("EVENTO"),
    logradouro: text("logradouro"),
    numero: text("numero"),
    complemento: text("complemento"),
    bairro: text("bairro"),
    cidade: text("cidade").notNull(),
    uf: text("uf").notNull(),
    cep: text("cep"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    capacidade: integer("capacidade"),
    // IAM_CONTROL: veio dos locais das turmas; a sincronização mantém nome e endereço e o time não os edita.
    // EVENTOS: cadastrado pelo time (ou pela SDC, no retorno da hospedagem).
    origem: text("origem").notNull().default("EVENTOS"),
    // id do local no IAM Control (endereco_eventos.id). Vazio enquanto a rota de turmas não manda o id: até lá o
    // local é reconhecido por nome + cidade + UF.
    iamControlEnderecoId: integer("iam_control_endereco_id"),
    criadoEm: timestamp("criado_em", { withTimezone: true }).notNull().defaultNow(),
    atualizadoEm: timestamp("atualizado_em", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    check("local_tipo_check", sql`${table.tipo} IN ('EVENTO', 'HOTEL', 'APARTAMENTO')`),
    check("local_uf_check", sql`${table.uf} ~ '^[A-Z]{2}$'`),
    check("local_capacidade_check", sql`${table.capacidade} IS NULL OR ${table.capacidade} > 0`),
    check("local_origem_check", sql`${table.origem} IN ('EVENTOS', 'IAM_CONTROL')`),
    check("local_iam_control_endereco_check", sql`${table.iamControlEnderecoId} IS NULL OR ${table.origem} = 'IAM_CONTROL'`),
    index("local_cidade_idx").on(table.uf, table.cidade),
    index("local_iam_control_endereco_idx").on(table.iamControlEnderecoId).where(sql`${table.iamControlEnderecoId} IS NOT NULL`),
  ],
);

