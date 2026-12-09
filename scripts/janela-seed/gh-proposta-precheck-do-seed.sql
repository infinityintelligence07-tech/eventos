-- O dono da função eventos.seed_precheck() só ganha SELECT por COLUNA (nunca nome, telefone, e-mail nem conteúdo sensível) e uma política SELECT (true) por tabela com RLS.
-- Sem este arquivo a função ERRA (fail closed) e o seed não roda. Reversível: gh-proposta-precheck-do-seed.down.sql.
-- Aplicar SÓ depois da 0030 confirmada. Fail closed (C1-2-B e C1-2-D):
--   1. o papel app_eventos_seed_precheck precisa existir;
--   2. ele não pode ter LOGIN, SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB nem REPLICATION;
--   3. eventos.seed_precheck() precisa existir e pertencer a ele;
--   4. não pode existir política de mesmo nome para outro papel (senão o DROP + CREATE a substituiria).
DO $$
DECLARE papel oid;
BEGIN
  SELECT oid INTO papel FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos_seed_precheck';
  IF papel IS NULL THEN
    RAISE EXCEPTION 'aplique antes a 0030 do Eventos (papel app_eventos_seed_precheck ausente)' USING ERRCODE = 'undefined_object';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE oid = papel
               AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)) THEN
    RAISE EXCEPTION 'arquivo do GH abortado: app_eventos_seed_precheck existe com LOGIN, SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB ou REPLICATION'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF to_regprocedure('eventos.seed_precheck()') IS NULL THEN
    RAISE EXCEPTION 'arquivo do GH abortado: eventos.seed_precheck() não existe (aplique antes a 0030 do Eventos)' USING ERRCODE = 'undefined_object';
  END IF;
  IF (SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure('eventos.seed_precheck()')) <> papel THEN
    RAISE EXCEPTION 'arquivo do GH abortado: eventos.seed_precheck() não pertence a app_eventos_seed_precheck (dono atual: %)',
      pg_catalog.pg_get_userbyid((SELECT p.proowner FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure('eventos.seed_precheck()')))
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_policy p
     WHERE p.polname = 'app_eventos_seed_precheck_select'
       AND p.polrelid IN ('core.pessoa'::regclass, 'core.notificacao'::regclass, 'sensivel.pessoa_dado_sensivel'::regclass, 'sensivel.pessoa_dados_bancarios'::regclass, 'sensivel.pessoa_documento'::regclass)
       AND p.polroles IS DISTINCT FROM ARRAY[papel]
  ) THEN
    RAISE EXCEPTION 'arquivo do GH abortado: já existe política app_eventos_seed_precheck_select para outro papel'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;
GRANT USAGE ON SCHEMA core, sensivel TO app_eventos_seed_precheck;
GRANT SELECT (id, deleted_at) ON core.pessoa TO app_eventos_seed_precheck;
GRANT SELECT (convocacao_id) ON core.notificacao TO app_eventos_seed_precheck;
GRANT SELECT (id) ON sensivel.pessoa_dado_sensivel, sensivel.pessoa_dados_bancarios, sensivel.pessoa_documento TO app_eventos_seed_precheck;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['core.pessoa','core.notificacao','sensivel.pessoa_dado_sensivel','sensivel.pessoa_dados_bancarios','sensivel.pessoa_documento'] LOOP
    IF (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid = t::regclass) THEN
      EXECUTE format('DROP POLICY IF EXISTS app_eventos_seed_precheck_select ON %s', t);
      EXECUTE format('CREATE POLICY app_eventos_seed_precheck_select ON %s FOR SELECT TO app_eventos_seed_precheck USING (true)', t);
    END IF;
  END LOOP;
END $$;
