-- Setup só de teste. O arquivo do GH (gh-proposta-precheck-do-seed.sql) não entra neste repositório.
-- O mínimo para eventos.seed_precheck() enxergar core e sensivel: GRANT de coluna e política SELECT (true)
-- para o dono app_eventos_seed_precheck, que a 0030 cria. Sem isto a função erra fechada.
GRANT USAGE ON SCHEMA core, sensivel TO app_eventos_seed_precheck;
GRANT SELECT (id, deleted_at) ON core.pessoa TO app_eventos_seed_precheck;
GRANT SELECT (convocacao_id) ON core.notificacao TO app_eventos_seed_precheck;
GRANT SELECT (id) ON sensivel.pessoa_dado_sensivel TO app_eventos_seed_precheck;
GRANT SELECT (id) ON sensivel.pessoa_dados_bancarios TO app_eventos_seed_precheck;
GRANT SELECT (id) ON sensivel.pessoa_documento TO app_eventos_seed_precheck;
DO $$
DECLARE alvo text;
BEGIN
  FOREACH alvo IN ARRAY ARRAY['core.pessoa','core.notificacao','sensivel.pessoa_dado_sensivel','sensivel.pessoa_dados_bancarios','sensivel.pessoa_documento'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS app_eventos_seed_precheck_select ON %s', alvo);
    EXECUTE format('CREATE POLICY app_eventos_seed_precheck_select ON %s FOR SELECT TO app_eventos_seed_precheck USING (true)', alvo);
  END LOOP;
END $$;
