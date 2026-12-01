-- Avisos dentro do sistema (fase 5 das trilhas, dez/2026): o sino do time e o da agência.
--   1. eventos.aviso: um aviso por público (TIME, LIDER, TIME_E_LIDER ou AGENCIA), com `chave` única para o mesmo aviso
--      não sair duas vezes.
--   2. eventos.aviso_lido: quem já leu, por pessoa do time ou da agência.
--   3. O worker passa a ler o que precisa para os avisos de prazo (trilhas, pedidos, hospedagem e configuração) e a
--      gravar e apagar avisos. Ele continua sem ler nada do core além dos polos.
-- Compatível com o código anterior: ele não lê as tabelas novas.
CREATE TABLE "eventos"."aviso" (
	"id" uuid PRIMARY KEY DEFAULT public.uuid_v7() NOT NULL,
	"tipo" text NOT NULL,
	"audiencia" text NOT NULL,
	"evento_id" uuid,
	"titulo" text NOT NULL,
	"detalhe" text NOT NULL,
	"href" text NOT NULL,
	"chave" text NOT NULL,
	"autor_usuario_id" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aviso_chave_unique" UNIQUE("chave"),
	CONSTRAINT "aviso_tipo_check" CHECK ("eventos"."aviso"."tipo" IN ('TRILHA_LIBERADA', 'PRAZO_DE_ENVIO', 'TRILHA_ENVIADA', 'PRAZO_DE_APROVACAO', 'TRILHA_NAO_APROVADA', 'TRILHA_APROVADA', 'PEDIDOS_LIBERADOS', 'IMPEDIMENTO', 'EVENTO_CONCLUIDO', 'TRILHA_REABERTA', 'PEDIDO_PARA_REVISAR', 'DATA_DO_EVENTO_MUDOU', 'EVENTO_CANCELADO', 'PEDIDO_ALTERADO', 'PEDIDO_CANCELADO')),
	CONSTRAINT "aviso_audiencia_check" CHECK ("eventos"."aviso"."audiencia" IN ('TIME', 'LIDER', 'TIME_E_LIDER', 'AGENCIA')),
	CONSTRAINT "aviso_textos_check" CHECK (length("eventos"."aviso"."titulo") BETWEEN 3 AND 200 AND length("eventos"."aviso"."detalhe") <= 600 AND length("eventos"."aviso"."chave") BETWEEN 3 AND 200),
	CONSTRAINT "aviso_href_check" CHECK ("eventos"."aviso"."href" ~ '^/[^/]' AND length("eventos"."aviso"."href") <= 300)
);
--> statement-breakpoint
CREATE TABLE "eventos"."aviso_lido" (
	"aviso_id" uuid NOT NULL,
	"usuario_id" uuid,
	"acesso_sdc_id" uuid,
	"lido_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aviso_lido_usuario_unique" UNIQUE("aviso_id","usuario_id"),
	CONSTRAINT "aviso_lido_acesso_sdc_unique" UNIQUE("aviso_id","acesso_sdc_id"),
	CONSTRAINT "aviso_lido_quem_check" CHECK (("eventos"."aviso_lido"."usuario_id" IS NULL) <> ("eventos"."aviso_lido"."acesso_sdc_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "eventos"."aviso" ADD CONSTRAINT "aviso_evento_id_evento_id_fk" FOREIGN KEY ("evento_id") REFERENCES "eventos"."evento"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos"."aviso" ADD CONSTRAINT "aviso_autor_usuario_id_usuario_id_fk" FOREIGN KEY ("autor_usuario_id") REFERENCES "core"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos"."aviso_lido" ADD CONSTRAINT "aviso_lido_aviso_id_aviso_id_fk" FOREIGN KEY ("aviso_id") REFERENCES "eventos"."aviso"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos"."aviso_lido" ADD CONSTRAINT "aviso_lido_usuario_id_usuario_id_fk" FOREIGN KEY ("usuario_id") REFERENCES "core"."usuario"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos"."aviso_lido" ADD CONSTRAINT "aviso_lido_acesso_sdc_id_acesso_sdc_id_fk" FOREIGN KEY ("acesso_sdc_id") REFERENCES "eventos"."acesso_sdc"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aviso_audiencia_idx" ON "eventos"."aviso" USING btree ("audiencia","criado_em");--> statement-breakpoint
CREATE INDEX "aviso_evento_idx" ON "eventos"."aviso" USING btree ("evento_id");--> statement-breakpoint
CREATE INDEX "aviso_autor_idx" ON "eventos"."aviso" USING btree ("autor_usuario_id");--> statement-breakpoint
CREATE INDEX "aviso_lido_usuario_idx" ON "eventos"."aviso_lido" USING btree ("usuario_id");--> statement-breakpoint
CREATE INDEX "aviso_lido_acesso_sdc_idx" ON "eventos"."aviso_lido" USING btree ("acesso_sdc_id");
--> statement-breakpoint
-- RLS e privilégios (0005 e 0009). O app grava avisos nas ações e marca como lido; as páginas só leem; o worker gera os
-- avisos de prazo e apaga os antigos.
ALTER TABLE eventos.aviso ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE eventos.aviso_lido ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON eventos.aviso TO app_eventos;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON eventos.aviso_lido TO app_eventos;
--> statement-breakpoint
GRANT SELECT ON eventos.aviso, eventos.aviso_lido TO app_eventos_leitura;
--> statement-breakpoint
CREATE POLICY app_eventos_escrita ON eventos.aviso FOR ALL TO app_eventos USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY app_eventos_escrita ON eventos.aviso_lido FOR ALL TO app_eventos USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY app_eventos_leitura_select ON eventos.aviso FOR SELECT TO app_eventos_leitura USING (true);
--> statement-breakpoint
CREATE POLICY app_eventos_leitura_select ON eventos.aviso_lido FOR SELECT TO app_eventos_leitura USING (true);
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  -- O papel do worker só existe onde a 0009 conseguiu criá-lo.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos_worker') THEN
    RETURN;
  END IF;
  GRANT SELECT, INSERT, DELETE ON eventos.aviso TO app_eventos_worker;
  CREATE POLICY app_eventos_worker_escrita ON eventos.aviso FOR ALL TO app_eventos_worker USING (true) WITH CHECK (true);
  FOREACH t IN ARRAY ARRAY['trilha_escala', 'pedido_sdc', 'voo_previsto', 'hospedagem', 'hospedagem_pessoa', 'quarto', 'quarto_ocupante', 'configuracao'] LOOP
    EXECUTE format('GRANT SELECT ON eventos.%I TO app_eventos_worker', t);
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'eventos' AND tablename = t AND policyname = 'app_eventos_worker_select') THEN
      EXECUTE format('CREATE POLICY app_eventos_worker_select ON eventos.%I FOR SELECT TO app_eventos_worker USING (true)', t);
    END IF;
  END LOOP;
END $$;
