-- Desfaz a 0031. Roda como postgres, numa transação. Idempotente.
-- Pré-requisitos: o worker já voltou a rodar como postgres (rollback da 2W: WORKER_DATABASE_URL removida e redeploy) e o
-- código do job que chama a função saiu do ar (senão a sincronização falha com 42883 até o redeploy).
-- Depois deste: gh-proposta-worker-core.down.sql (lado GH) pode remover o papel dono.
-- Estado final do pg-boss: tudo de volta ao postgres e a participação de volta ao que era em 08/12
-- (admin=true, inherit=false, set=false, grantor supabase_admin): só a linha concedida por postgres na 0031 sai.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- B) pgboss_eventos de volta ao postgres: schema primeiro (postgres tem CREATE no banco), depois os objetos.
DO $$
DECLARE o record;
BEGIN
  IF to_regnamespace('pgboss_eventos') IS NOT NULL THEN
    IF (SELECT n.nspowner FROM pg_catalog.pg_namespace n WHERE n.nspname = 'pgboss_eventos') <> 'postgres'::regrole THEN
      ALTER SCHEMA pgboss_eventos OWNER TO postgres;
    END IF;
    FOR o IN SELECT c.oid::regclass AS nome, c.relkind FROM pg_catalog.pg_class c
              WHERE c.relnamespace = 'pgboss_eventos'::regnamespace AND c.relkind IN ('r','p','v','m','f','S')
                AND c.relowner <> 'postgres'::regrole
                -- sequência de coluna (serial/identity) acompanha a tabela; partições NÃO (ALTER TABLE não desce nelas)
                                AND NOT (c.relkind = 'S' AND EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_class'::regclass
                                  AND d.objid = c.oid AND d.refobjsubid > 0 AND d.deptype IN ('a','i')))
    LOOP
      EXECUTE format(CASE o.relkind WHEN 'S' THEN 'ALTER SEQUENCE %s OWNER TO postgres'
                                    WHEN 'v' THEN 'ALTER VIEW %s OWNER TO postgres'
                                    WHEN 'm' THEN 'ALTER MATERIALIZED VIEW %s OWNER TO postgres'
                                    WHEN 'f' THEN 'ALTER FOREIGN TABLE %s OWNER TO postgres'
                                    ELSE 'ALTER TABLE %s OWNER TO postgres' END, o.nome);
    END LOOP;
    FOR o IN SELECT p.oid::regprocedure AS nome, p.prokind FROM pg_catalog.pg_proc p
              WHERE p.pronamespace = 'pgboss_eventos'::regnamespace AND p.proowner <> 'postgres'::regrole
    LOOP
      EXECUTE format(CASE o.prokind WHEN 'p' THEN 'ALTER PROCEDURE %s OWNER TO postgres'
                                    WHEN 'a' THEN 'ALTER AGGREGATE %s OWNER TO postgres'
                                    ELSE 'ALTER FUNCTION %s OWNER TO postgres' END, o.nome);
    END LOOP;
    FOR o IN SELECT t.oid::regtype AS nome FROM pg_catalog.pg_type t
              WHERE t.typnamespace = 'pgboss_eventos'::regnamespace AND t.typowner <> 'postgres'::regrole
                AND (t.typtype IN ('e','d','r','m') OR (t.typtype = 'c' AND (SELECT c.relkind FROM pg_catalog.pg_class c WHERE c.oid = t.typrelid) = 'c'))
    LOOP
      EXECUTE format('ALTER TYPE %s OWNER TO postgres', o.nome);
    END LOOP;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA pgboss_eventos REVOKE ALL ON TABLES FROM app_eventos_worker;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA pgboss_eventos REVOKE ALL ON SEQUENCES FROM app_eventos_worker;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA pgboss_eventos REVOKE ALL ON FUNCTIONS FROM app_eventos_worker;
  END IF;
END $$;

-- Participação: remove só a linha concedida por postgres (REVOKE remove os grants do grantor atual). A de
-- supabase_admin (admin=true, inherit=false, set=false) fica. Em banco onde a 0031 rodou como outro papel, use GRANTED BY.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m
              WHERE m.roleid = 'app_eventos_worker'::regrole AND m.member = 'postgres'::regrole
                AND m.grantor = 'postgres'::regrole) THEN
    REVOKE app_eventos_worker FROM postgres GRANTED BY postgres;
  END IF;
END $$;

-- A) A função e o que o dono tem em eventos.* (o papel em si é do lado GH).
DROP FUNCTION IF EXISTS eventos.sincronizar_colaborador(bigint, text, text, text, boolean, boolean, text[]);
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT tablename, policyname FROM pg_catalog.pg_policies
            WHERE schemaname = 'eventos' AND policyname LIKE 'eventos_sync_colaborador_%'
  LOOP
    EXECUTE format('DROP POLICY %I ON eventos.%I', p.policyname, p.tablename);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'eventos_sync_colaborador_dono') THEN
    REVOKE ALL ON eventos.pessoa_evento, eventos.pessoa_funcao, eventos.funcao, eventos.registro_acao FROM eventos_sync_colaborador_dono;
    REVOKE ALL ON SCHEMA eventos FROM eventos_sync_colaborador_dono;
  END IF;
END $$;
COMMIT;
