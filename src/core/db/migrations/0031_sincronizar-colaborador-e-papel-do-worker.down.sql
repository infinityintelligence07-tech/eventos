-- Desfaz a 0031. Roda como postgres, numa transação. Idempotente.
-- Pré-requisitos: o worker já voltou a rodar como postgres (rollback da 2W: WORKER_DATABASE_URL removida e redeploy) e o
-- código do job que chama a função saiu do ar (senão a sincronização falha com 42883 até o redeploy).
-- Depois deste: gh-proposta-worker-core.down.sql (lado GH) pode remover o papel dono.
-- DEPOIS DA FASE 6 (GDT-14, achado 4): se fase6-revoke-postgres-worker.sql já rodou, o postgres não alcança mais o
--   app_eventos_worker (dono de pgboss_eventos) e este .down falharia em "must be owner of schema pgboss_eventos".
--   Rode ANTES o fase6-revoke-postgres-worker.down.sql. Este .down detecta isso na PRÉ-CHECAGEM abaixo e aborta antes de
--   mexer em qualquer coisa.
-- Participação (GDT-14, achado 5): volta ao estado ANTERIOR à 0031, lido do marcador [[0031-participacao: ...]] gravado
--   pela 0031 (B.0) no COMMENT ON ROLE app_eventos_worker. "antes=ausente": revoga a linha de grantor postgres;
--   "antes=presente;...": restaura admin/inherit/set anteriores. Sem marcador: se nada da 0031 está aplicado (pgboss do
--   postgres, sem a função, sem a linha de grantor postgres) é no-op; senão aborta. A 0031 é a única dona desse GRANT.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- 0) Pré-checagem (antes de qualquer alteração).
DO $$
DECLARE
  v_com text; v_n integer; v_f6 integer; v_m31 integer; v_linha integer;
  v_schema_worker boolean := false; v_funcao boolean; v_extra boolean := false;
BEGIN
  SELECT pg_catalog.shobj_description(r.oid, 'pg_authid') INTO v_com FROM pg_catalog.pg_roles r WHERE r.rolname = 'app_eventos_worker';
  SELECT count(*) INTO v_f6  FROM pg_catalog.regexp_matches(coalesce(v_com, ''), '\[\[fase6-participacao:', 'g');
  SELECT count(*) INTO v_m31 FROM pg_catalog.regexp_matches(coalesce(v_com, ''), '\[\[0031-participacao:', 'g');
  SELECT count(*) INTO v_linha FROM pg_catalog.pg_auth_members m
   WHERE m.roleid = 'app_eventos_worker'::regrole AND m.member = 'postgres'::regrole AND m.grantor = 'postgres'::regrole;
  IF to_regnamespace('pgboss_eventos') IS NOT NULL THEN
    v_schema_worker := (SELECT n.nspowner = 'app_eventos_worker'::regrole FROM pg_catalog.pg_namespace n WHERE n.nspname = 'pgboss_eventos');
    SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_class c WHERE c.relnamespace = 'pgboss_eventos'::regnamespace AND c.relowner = 'app_eventos_worker'::regrole)
        OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.pronamespace = 'pgboss_eventos'::regnamespace AND p.proowner = 'app_eventos_worker'::regrole)
      INTO v_extra;
  END IF;
  v_funcao := to_regprocedure('eventos.sincronizar_colaborador(bigint,text,text,text,boolean,boolean,text[])') IS NOT NULL;
  IF v_f6 > 0 THEN
    RAISE EXCEPTION '0031.down: a Fase 6 está aplicada (marcador [[fase6-participacao: ...]] presente). Rode antes fase6-revoke-postgres-worker.down.sql. Nada foi desfeito.';
  END IF;
  IF (v_schema_worker OR v_extra) AND NOT pg_catalog.pg_has_role('postgres', 'app_eventos_worker', 'USAGE') THEN
    RAISE EXCEPTION '0031.down: pgboss_eventos é do app_eventos_worker e o postgres não o alcança (participação sem INHERIT). Rode antes fase6-revoke-postgres-worker.down.sql. Nada foi desfeito.';
  END IF;
  IF v_m31 = 0 AND (v_schema_worker OR v_extra OR v_funcao) THEN
    RAISE EXCEPTION '0031.down: marcador [[0031-participacao: ...]] ausente, mas há objetos da 0031 (pgboss do worker=%, função=%). Estado inesperado; nada foi desfeito.',
      v_schema_worker OR v_extra, v_funcao;
  END IF;
  IF v_m31 > 1 THEN
    RAISE EXCEPTION '0031.down: % marcadores [[0031-participacao: ...]]. Nada foi desfeito.', v_m31;
  END IF;
END $$;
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

-- Participação: volta ao estado ANTERIOR à 0031, lido do marcador [[0031-participacao: ...]] (a pré-checagem do início já
-- garantiu que ele existe, é único e que a Fase 6 não está aplicada; sem marcador só se chega aqui se nada da 0031 está
-- aplicado, e então este bloco não faz nada). Confere antes que o estado atual é o que a 0031 deixou (linha de grantor
-- postgres com inherit=true e set=true). Remove só o próprio marcador; outros marcadores no comentário ficam.
-- A linha de supabase_admin (admin=true, inherit=false, set=false) nunca é tocada.
DO $$
DECLARE
  v_com text; v_marc text; v_antes text;
  v_adm_a boolean; v_inh_a boolean; v_set_a boolean;
  v_n integer; v_adm boolean; v_inh boolean; v_set boolean; v_novo text;
BEGIN
  SELECT pg_catalog.shobj_description(r.oid, 'pg_authid') INTO v_com FROM pg_catalog.pg_roles r WHERE r.rolname = 'app_eventos_worker';
  SELECT count(*) INTO v_n FROM pg_catalog.regexp_matches(coalesce(v_com, ''), '\[\[0031-participacao:', 'g');
  IF v_n = 0 THEN
    RETURN;
  END IF;
  v_marc := (pg_catalog.regexp_match(v_com, '\[\[0031-participacao: ([^\]]*)\]\]'))[1];
  IF v_marc = 'antes=ausente' THEN
    v_antes := 'ausente';
  ELSIF v_marc ~ '^antes=presente;admin=(true|false);inherit=(true|false);set=(true|false)$' THEN
    v_antes := 'presente';
    v_adm_a := (pg_catalog.regexp_match(v_marc, 'admin=(true|false)'))[1]::boolean;
    v_inh_a := (pg_catalog.regexp_match(v_marc, 'inherit=(true|false)'))[1]::boolean;
    v_set_a := (pg_catalog.regexp_match(v_marc, 'set=(true|false)'))[1]::boolean;
  ELSE
    RAISE EXCEPTION '0031.down: marcador [[0031-participacao: ...]] malformado (%). Nada foi desfeito.', v_marc;
  END IF;
  SELECT count(*), bool_and(m.admin_option), bool_and(m.inherit_option), bool_and(m.set_option)
    INTO v_n, v_adm, v_inh, v_set
    FROM pg_catalog.pg_auth_members m
   WHERE m.roleid = 'app_eventos_worker'::regrole AND m.member = 'postgres'::regrole AND m.grantor = 'postgres'::regrole;
  IF v_n <> 1 OR NOT v_inh OR NOT v_set THEN
    RAISE EXCEPTION '0031.down: estado atual da participação diferente do que a 0031 deixou (linhas=%, inherit=%, set=%). Nada foi desfeito.', v_n, v_inh, v_set;
  END IF;
  IF v_antes = 'presente' AND v_adm IS DISTINCT FROM v_adm_a THEN
    RAISE EXCEPTION '0031.down: admin da participação mudou depois da 0031 (antes=%, agora=%). Nada foi desfeito.', v_adm_a, v_adm;
  END IF;
  IF v_antes = 'ausente' THEN
    REVOKE app_eventos_worker FROM postgres GRANTED BY postgres;
  ELSE
    EXECUTE format('GRANT app_eventos_worker TO postgres WITH ADMIN %s, INHERIT %s, SET %s',
                   CASE WHEN v_adm_a THEN 'TRUE' ELSE 'FALSE' END, CASE WHEN v_inh_a THEN 'TRUE' ELSE 'FALSE' END,
                   CASE WHEN v_set_a THEN 'TRUE' ELSE 'FALSE' END);
  END IF;
  v_novo := pg_catalog.btrim(pg_catalog.regexp_replace(v_com, '\s*\[\[0031-participacao: [^\]]*\]\]', ''));
  EXECUTE format('COMMENT ON ROLE app_eventos_worker IS %s', CASE WHEN v_novo = '' THEN 'NULL' ELSE quote_literal(v_novo) END);
END $$;

-- A) A função e o que o dono tem em eventos.* (o papel em si é do lado GH).
DROP FUNCTION IF EXISTS eventos.logins_ativos_fora_do_iam(text[]);
DROP FUNCTION IF EXISTS eventos.sincronizar_colaborador(bigint, text, text, text, boolean, boolean, text[]);
-- Achado 7: a policy de INSERT do worker na trilha volta a WITH CHECK (true).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'eventos' AND tablename = 'registro_acao'
              AND policyname = 'app_eventos_worker_historico_insert') THEN
    ALTER POLICY app_eventos_worker_historico_insert ON eventos.registro_acao WITH CHECK (true);
  END IF;
END $$;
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
