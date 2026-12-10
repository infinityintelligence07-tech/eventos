-- PROPOSTA v5 (revisão do PR #113: P113-4, P113-5, P113-8; não aplicada em lugar nenhum). Manifesto do seed de demonstração + papel app_eventos_seed.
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
  -- Dono da função de pré-checagem (P113-5): papel próprio, só dono da função, nunca LOGIN.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos_seed_precheck') THEN
    BEGIN
      CREATE ROLE app_eventos_seed_precheck NOLOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END IF;
  -- Fail closed: se um dos dois papéis já existia com atributo perigoso, a 0030 inteira aborta.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname IN ('app_eventos_seed', 'app_eventos_seed_precheck')
               AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)) THEN
    RAISE EXCEPTION '0030 abortada: app_eventos_seed ou app_eventos_seed_precheck existe com LOGIN, SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB ou REPLICATION'
      USING ERRCODE = 'insufficient_privilege';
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
    -- P113-4: o id tem de ser UUIDv5 (nibble de versão '5': os do seed; os reais são v7) E estar no manifesto vivo.
    EXECUTE format('CREATE POLICY app_eventos_seed_delete ON eventos.%1$I FOR DELETE TO app_eventos_seed USING (substring(%1$I.id::text from 15 for 1) = ''5'' AND EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = %1$L AND s.pk = %1$I.id AND s.removido_em IS NULL))', t);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE POLICY app_eventos_seed_delete ON eventos.voo_previsto FOR DELETE TO app_eventos_seed
  USING (EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'voo_previsto' AND s.pk = voo_previsto.evento_id AND s.pk2 = voo_previsto.pessoa_id AND s.removido_em IS NULL
                  AND s.criado_em = voo_previsto.criado_em)); -- chave natural, sem id: só vale a linha criada na MESMA transação do item do manifesto (os dois criado_em = now())
--> statement-breakpoint
-- P113-4: o papel não autoriza o DELETE de linha real registrando-a no manifesto: id v5 (ou voo_previsto, chave natural), carimbo do servidor, linha viva.
-- quarto_ocupante usa pk = quarto_id (v5, quarto semeado).
CREATE POLICY app_eventos_seed_insert ON eventos.seed_item FOR INSERT TO app_eventos_seed
  WITH CHECK (criado_em = pg_catalog.now() AND removido_em IS NULL AND (tabela = 'voo_previsto' OR substring(pk::text from 15 for 1) = '5'));
--> statement-breakpoint
CREATE POLICY app_eventos_seed_marcar ON eventos.seed_item FOR UPDATE TO app_eventos_seed USING (removido_em IS NULL) WITH CHECK (removido_em IS NOT NULL); -- só marca, nunca desmarca
--> statement-breakpoint
-- P113-4: auditoria só com entidade CONFIGURACAO, origem USUARIO, as 2 ações do seed, sem evento/pessoa, carimbo do servidor e
-- ATOR = o usuário gravado no comentário do papel (COMMENT ON ROLE app_eventos_seed IS 'ator=<uuid>', feito pelo DevOps na janela;
-- o papel não consegue mudar o próprio comentário). Sem comentário, nada passa (fail closed).
CREATE POLICY app_eventos_seed_historico_insert ON eventos.registro_acao FOR INSERT TO app_eventos_seed
  WITH CHECK (entidade = 'CONFIGURACAO' AND origem = 'USUARIO' AND acao IN ('SEED_DEMO_EXECUTADO', 'SEED_DEMO_LIMPO')
              AND evento_id IS NULL AND em_nome_de_pessoa_id IS NULL AND acesso_sdc_id IS NULL AND criado_em = pg_catalog.now()
              AND usuario_id IS NOT NULL
              AND usuario_id::text = (SELECT substring(pg_catalog.shobj_description(r.oid, 'pg_authid') from 'ator=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})')
                                        FROM pg_catalog.pg_roles r WHERE r.rolname = 'app_eventos_seed'));
--> statement-breakpoint
-- Leitura do manifesto pelo app/worker (os dois papéis já foram exigidos no início desta migration).
GRANT SELECT ON eventos.seed_item TO app_eventos, app_eventos_worker;
--> statement-breakpoint
CREATE POLICY seed_item_leitura_app ON eventos.seed_item FOR SELECT TO app_eventos, app_eventos_worker USING (true);
--> statement-breakpoint
-- P113-5: pré-checagem do seed por função SECURITY DEFINER que devolve SÓ CONTAGENS. app_eventos_seed continua sem nenhum privilégio em core.* e sensivel.*.
-- Dono dedicado (NOLOGIN, NOBYPASSRLS), só SELECT por COLUNA no mínimo necessário. Em core/sensivel (objetos do GH) o dono recebe o GRANT/política
-- pelo arquivo do GH (gh-proposta-precheck-do-seed.sql), fora desta migration: esta 0030 só cria objetos do Eventos.
GRANT USAGE ON SCHEMA eventos TO app_eventos_seed_precheck;
--> statement-breakpoint
GRANT SELECT (id, status) ON eventos.mensagem TO app_eventos_seed_precheck;
--> statement-breakpoint
GRANT SELECT (tabela, pk, removido_em) ON eventos.seed_item TO app_eventos_seed_precheck;
--> statement-breakpoint
GRANT SELECT (origem, acao, criado_em) ON eventos.registro_acao TO app_eventos_seed_precheck;
--> statement-breakpoint
GRANT SELECT (id) ON eventos.convocacao TO app_eventos_seed_precheck;
--> statement-breakpoint
GRANT SELECT (iam_control_user_id) ON eventos.pessoa_evento TO app_eventos_seed_precheck;
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['mensagem','seed_item','registro_acao','convocacao','pessoa_evento'] LOOP
    EXECUTE format('CREATE POLICY app_eventos_seed_precheck_select ON eventos.%I FOR SELECT TO app_eventos_seed_precheck USING (true)', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- Contagens, sem parâmetro, sem SQL dinâmico, sem devolver chave nem texto. search_path fixo; objetos qualificados.
-- Fail closed duplo: (1) roda só como o dono; (2) se alguma tabela lida tem RLS ligada e NENHUMA política SELECT (true) para o dono, ERRA
-- em vez de contar 0 linhas (o que pareceria "sem dado real"). O gate de pessoas (P113-1) fica no código do seed: aborta se pessoas_com_iam > 0.
CREATE FUNCTION eventos.seed_precheck()
RETURNS TABLE (sensivel integer, mensagens_enviadas_fora_do_seed integer, registro_usuario_recente integer,
               pessoas_com_iam integer, pessoas_total integer, notificacoes_em_convocacao_semeada integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $fn$
DECLARE v_dono oid;
BEGIN
  IF session_user IS NULL OR current_user <> 'app_eventos_seed_precheck' THEN
    RAISE EXCEPTION 'seed_precheck: dono inesperado (%)', current_user USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT r.oid INTO v_dono FROM pg_catalog.pg_roles r WHERE r.rolname = 'app_eventos_seed_precheck';
  IF EXISTS (
    SELECT 1
      FROM unnest(ARRAY['core.pessoa','core.notificacao','sensivel.pessoa_dado_sensivel','sensivel.pessoa_dados_bancarios','sensivel.pessoa_documento',
                        'eventos.mensagem','eventos.seed_item','eventos.registro_acao','eventos.convocacao','eventos.pessoa_evento']) AS t(nome)
      JOIN pg_catalog.pg_class c ON c.oid = t.nome::pg_catalog.regclass
     WHERE c.relrowsecurity
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policy p
                        WHERE p.polrelid = c.oid AND p.polcmd IN ('*', 'r') AND p.polpermissive
                          AND (p.polroles = '{0}'::pg_catalog.oid[] OR v_dono = ANY (p.polroles))
                          AND pg_catalog.pg_get_expr(p.polqual, p.polrelid) = 'true')
  ) THEN
    RAISE EXCEPTION 'seed_precheck: falta política SELECT (true) para o dono em alguma tabela com RLS (aplique o arquivo do GH)' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT
    ((SELECT count(*) FROM sensivel.pessoa_dado_sensivel) + (SELECT count(*) FROM sensivel.pessoa_dados_bancarios) + (SELECT count(*) FROM sensivel.pessoa_documento))::integer,
    (SELECT count(*) FROM eventos.mensagem m WHERE m.status = 'ENVIADA'
        AND NOT EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'mensagem' AND s.pk = m.id AND s.removido_em IS NULL))::integer,
    (SELECT count(*) FROM eventos.registro_acao r WHERE r.origem = 'USUARIO' AND r.acao NOT LIKE 'SEED\_DEMO%' AND r.criado_em > pg_catalog.now() - interval '30 days')::integer,
    (SELECT count(*) FROM eventos.pessoa_evento pe WHERE pe.iam_control_user_id IS NOT NULL)::integer,
    (SELECT count(*) FROM core.pessoa p WHERE p.deleted_at IS NULL)::integer,
    (SELECT count(*) FROM core.notificacao n WHERE n.convocacao_id IN (SELECT s.pk FROM eventos.seed_item s WHERE s.tabela = 'convocacao' AND s.removido_em IS NULL))::integer;
END
$fn$;
--> statement-breakpoint
GRANT CREATE ON SCHEMA eventos TO app_eventos_seed_precheck;
--> statement-breakpoint
-- Privilégios da função ficam ANTES da troca de dono: depois dela o migrador deixa de ser dono e o GRANT/REVOKE viraria no-op (WARNING) se ele não for superusuário.
REVOKE ALL ON FUNCTION eventos.seed_precheck() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION eventos.seed_precheck() TO app_eventos_seed;
--> statement-breakpoint
-- Migrador CREATEROLE sem superusuário (postgres do Supabase): ALTER OWNER exige poder fazer SET ROLE no novo dono. A associação é temporária: vive só nesta transação (um ROLLBACK desfaz o GRANT) e é revogada logo depois.
GRANT app_eventos_seed_precheck TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
--> statement-breakpoint
ALTER FUNCTION eventos.seed_precheck() OWNER TO app_eventos_seed_precheck;
--> statement-breakpoint
REVOKE app_eventos_seed_precheck FROM CURRENT_USER;
--> statement-breakpoint
REVOKE CREATE ON SCHEMA eventos FROM app_eventos_seed_precheck;
