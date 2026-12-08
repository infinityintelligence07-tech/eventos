-- PROPOSTA (não aplicada em lugar nenhum). Manifesto do seed de demonstração + papel app_eventos_seed.
-- Expand puro: tabela nova e papel novo. Nenhuma linha existente é alterada.
-- 1) Manifesto: o que o seed INSERIU (só INSERT; não há UPDATE). Nunca apagado; a limpeza marca removido_em.
-- Leitura do manifesto pelos filtros do app (avisos-do-dia, excecoes-do-evento, linkDoWhatsApp): só SELECT.
-- Ordem: no origin/main, app_eventos nasce na 0005 e app_eventos_worker na 0009; ambas vêm antes desta 0030.
-- FAIL CLOSED (retrabalho 3): se app_eventos ou app_eventos_worker faltar, RAISE EXCEPTION (SQLSTATE 42704, undefined_object).
-- A checagem vem ANTES de qualquer DDL, então a 0030 inteira aborta sem deixar nada criado, mesmo fora de transação.
DO $$
DECLARE faltam text[] := ARRAY[]::text[]; p text;
BEGIN
  FOREACH p IN ARRAY ARRAY['app_eventos','app_eventos_worker'] LOOP
    IF to_regrole(p) IS NULL THEN faltam := faltam || p; END IF;
  END LOOP;
  IF cardinality(faltam) > 0 THEN
    RAISE EXCEPTION '0030 abortada: papel(éis) ausente(s): %. Aplique antes a migration que cria o papel (0005/0009 do main).', array_to_string(faltam, ', ')
      USING ERRCODE = 'undefined_object';
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE "eventos"."seed_item" (
	"execucao" uuid NOT NULL,
	"tabela" text NOT NULL,
	"pk" uuid NOT NULL,
	"pk2" uuid DEFAULT '00000000-0000-0000-0000-000000000000' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"removido_em" timestamp with time zone,
	CONSTRAINT "seed_item_pkey" PRIMARY KEY("execucao","tabela","pk","pk2"),
	CONSTRAINT "seed_item_tabela_check" CHECK ("tabela" IN ('convocacao','pedido_sdc','trecho_voo','hospedagem','quarto','quarto_ocupante','trilha_escala','mensagem','voo_previsto'))
);
--> statement-breakpoint
ALTER TABLE "eventos"."seed_item" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON "eventos"."seed_item" FROM PUBLIC;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos_seed') THEN
    BEGIN
      CREATE ROLE app_eventos_seed NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA eventos TO app_eventos_seed;
--> statement-breakpoint
-- Lê só o que precisa para escolher onde semear. presenca: só SELECT, para a limpeza abortar se houver presença presa a convocação semeada (o FK é CASCADE). Sem nenhum privilégio em core.*: o FK de convocacao/pedido_sdc para core.pessoa é conferido pelo dono da tabela.
GRANT SELECT ON eventos.evento, eventos.escala, eventos.local, eventos.pessoa_evento, eventos.tipo_evento, eventos.modelo_copy, eventos.registro_acao, eventos.solicitacao_custo, eventos.presenca TO app_eventos_seed;
--> statement-breakpoint
GRANT SELECT, INSERT ON eventos.convocacao, eventos.pedido_sdc, eventos.trecho_voo, eventos.hospedagem, eventos.quarto, eventos.quarto_ocupante, eventos.trilha_escala, eventos.mensagem, eventos.voo_previsto TO app_eventos_seed;
--> statement-breakpoint
-- DELETE só nas tabelas com id próprio do seed (quarto_ocupante sai em cascata por quarto); a política abaixo limita ao manifesto.
GRANT DELETE ON eventos.convocacao, eventos.pedido_sdc, eventos.trecho_voo, eventos.hospedagem, eventos.quarto, eventos.trilha_escala, eventos.mensagem, eventos.voo_previsto TO app_eventos_seed;
--> statement-breakpoint
GRANT INSERT ON eventos.registro_acao TO app_eventos_seed;
--> statement-breakpoint
GRANT SELECT, INSERT ON eventos.seed_item TO app_eventos_seed;
--> statement-breakpoint
GRANT UPDATE (removido_em) ON eventos.seed_item TO app_eventos_seed;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.uuid_v7() TO app_eventos_seed;
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['evento','escala','local','pessoa_evento','tipo_evento','modelo_copy','registro_acao','solicitacao_custo','presenca','seed_item'] LOOP
    EXECUTE format('CREATE POLICY app_eventos_seed_select ON eventos.%I FOR SELECT TO app_eventos_seed USING (true)', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['convocacao','pedido_sdc','trecho_voo','hospedagem','quarto','quarto_ocupante','trilha_escala','mensagem','voo_previsto'] LOOP
    EXECUTE format('CREATE POLICY app_eventos_seed_select ON eventos.%I FOR SELECT TO app_eventos_seed USING (true)', t);
    EXECUTE format('CREATE POLICY app_eventos_seed_insert ON eventos.%I FOR INSERT TO app_eventos_seed WITH CHECK (true)', t);
  END LOOP;
  -- DELETE só de linha que está no manifesto, ainda não removida.
  FOREACH t IN ARRAY ARRAY['convocacao','pedido_sdc','trecho_voo','hospedagem','quarto','trilha_escala','mensagem'] LOOP
    EXECUTE format('CREATE POLICY app_eventos_seed_delete ON eventos.%1$I FOR DELETE TO app_eventos_seed USING (EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = %1$L AND s.pk = %1$I.id AND s.removido_em IS NULL))', t);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE POLICY app_eventos_seed_delete ON eventos.voo_previsto FOR DELETE TO app_eventos_seed
  USING (EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'voo_previsto' AND s.pk = voo_previsto.evento_id AND s.pk2 = voo_previsto.pessoa_id AND s.removido_em IS NULL));
--> statement-breakpoint
CREATE POLICY app_eventos_seed_insert ON eventos.seed_item FOR INSERT TO app_eventos_seed WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY app_eventos_seed_marcar ON eventos.seed_item FOR UPDATE TO app_eventos_seed USING (removido_em IS NULL) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY app_eventos_seed_historico_insert ON eventos.registro_acao FOR INSERT TO app_eventos_seed WITH CHECK (true);
--> statement-breakpoint
-- Leitura do manifesto pelo app/worker (os dois papéis já foram exigidos no início desta migration).
GRANT SELECT ON eventos.seed_item TO app_eventos, app_eventos_worker;
--> statement-breakpoint
CREATE POLICY seed_item_leitura_app ON eventos.seed_item FOR SELECT TO app_eventos, app_eventos_worker USING (true);
