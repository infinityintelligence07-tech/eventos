-- Liberação para a agência (fase 3 das trilhas, nov/2026). Duas mudanças:
--   1. eventos.voo_previsto: o voo que quem monta preenche para quem vai de avião, antes de enviar a trilha com voo.
--      Ainda não é pedido, e a agência não vê. Quando a líder aprova a trilha, vira pedido_sdc e a linha é apagada.
--   2. pedido_sdc.andamento: a agência diz que está cuidando do pedido (EM_ANDAMENTO) ou que travou (IMPEDIDO, com o
--      motivo). Só vale enquanto o pedido espera a compra; qualquer mudança do pedido limpa.
-- Compatível com o código anterior: ele não lê a tabela nova, e as três colunas novas são opcionais (ficam vazias).
CREATE TABLE "eventos"."voo_previsto" (
	"evento_id" uuid NOT NULL,
	"pessoa_id" uuid NOT NULL,
	"origem_cidade" text NOT NULL,
	"destino_cidade" text NOT NULL,
	"data_ida" date NOT NULL,
	"data_volta" date,
	"preferencia_ida" text,
	"preferencia_volta" text,
	"observacao" text,
	"criado_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "voo_previsto_evento_id_pessoa_id_pk" PRIMARY KEY("evento_id","pessoa_id"),
	CONSTRAINT "voo_previsto_cidades_check" CHECK (length("eventos"."voo_previsto"."origem_cidade") BETWEEN 2 AND 80 AND length("eventos"."voo_previsto"."destino_cidade") BETWEEN 2 AND 80),
	CONSTRAINT "voo_previsto_datas_check" CHECK ("eventos"."voo_previsto"."data_volta" IS NULL OR "eventos"."voo_previsto"."data_volta" >= "eventos"."voo_previsto"."data_ida"),
	CONSTRAINT "voo_previsto_preferencia_check" CHECK (("eventos"."voo_previsto"."preferencia_ida" IS NULL OR "eventos"."voo_previsto"."preferencia_ida" IN ('MANHA', 'TARDE', 'NOITE', 'QUALQUER')) AND ("eventos"."voo_previsto"."preferencia_volta" IS NULL OR "eventos"."voo_previsto"."preferencia_volta" IN ('MANHA', 'TARDE', 'NOITE', 'QUALQUER'))),
	CONSTRAINT "voo_previsto_observacao_check" CHECK ("eventos"."voo_previsto"."observacao" IS NULL OR length("eventos"."voo_previsto"."observacao") <= 500)
);
--> statement-breakpoint
ALTER TABLE "eventos"."pedido_sdc" ADD COLUMN "andamento" text;--> statement-breakpoint
ALTER TABLE "eventos"."pedido_sdc" ADD COLUMN "andamento_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "eventos"."pedido_sdc" ADD COLUMN "andamento_motivo" text;--> statement-breakpoint
ALTER TABLE "eventos"."voo_previsto" ADD CONSTRAINT "voo_previsto_evento_id_evento_id_fk" FOREIGN KEY ("evento_id") REFERENCES "eventos"."evento"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos"."voo_previsto" ADD CONSTRAINT "voo_previsto_pessoa_id_pessoa_id_fk" FOREIGN KEY ("pessoa_id") REFERENCES "core"."pessoa"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos"."voo_previsto" ADD CONSTRAINT "voo_previsto_criado_por_usuario_id_fk" FOREIGN KEY ("criado_por") REFERENCES "core"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "voo_previsto_pessoa_idx" ON "eventos"."voo_previsto" USING btree ("pessoa_id");--> statement-breakpoint
CREATE INDEX "voo_previsto_criado_por_idx" ON "eventos"."voo_previsto" USING btree ("criado_por");--> statement-breakpoint
ALTER TABLE "eventos"."pedido_sdc" ADD CONSTRAINT "pedido_sdc_andamento_check" CHECK ("eventos"."pedido_sdc"."andamento" IS NULL OR ("eventos"."pedido_sdc"."andamento" IN ('EM_ANDAMENTO', 'IMPEDIDO') AND "eventos"."pedido_sdc"."situacao" IN ('PEDIDO', 'ALTERADO') AND "eventos"."pedido_sdc"."andamento_em" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "eventos"."pedido_sdc" ADD CONSTRAINT "pedido_sdc_andamento_motivo_check" CHECK (("eventos"."pedido_sdc"."andamento" IS NOT DISTINCT FROM 'IMPEDIDO') = ("eventos"."pedido_sdc"."andamento_motivo" IS NOT NULL) AND ("eventos"."pedido_sdc"."andamento_motivo" IS NULL OR length("eventos"."pedido_sdc"."andamento_motivo") BETWEEN 3 AND 500));
--> statement-breakpoint
-- RLS e privilégios (0005): o app preenche, corrige e apaga o voo previsto; as páginas só leem. pedido_sdc já tem
-- privilégio na tabela inteira, que vale para as colunas novas.
ALTER TABLE eventos.voo_previsto ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON eventos.voo_previsto TO app_eventos;
--> statement-breakpoint
GRANT SELECT ON eventos.voo_previsto TO app_eventos_leitura;
--> statement-breakpoint
CREATE POLICY app_eventos_escrita ON eventos.voo_previsto FOR ALL TO app_eventos USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY app_eventos_leitura_select ON eventos.voo_previsto FOR SELECT TO app_eventos_leitura USING (true);
