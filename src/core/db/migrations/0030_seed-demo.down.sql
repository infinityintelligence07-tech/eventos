-- Reverte a 0030. Recusa se ainda houver linha semeada não removida (apague antes com demo:limpar).
-- Leitura do manifesto pelo app/worker: espelho do fail closed da 0030. Se app_eventos ou app_eventos_worker faltar,
-- RAISE EXCEPTION (42704) antes de qualquer DROP, e o .down inteiro aborta sem alterar nada.
DO $$
DECLARE faltam text[] := ARRAY[]::text[]; p text;
BEGIN
  FOREACH p IN ARRAY ARRAY['app_eventos','app_eventos_worker'] LOOP
    IF to_regrole(p) IS NULL THEN faltam := faltam || p; END IF;
  END LOOP;
  IF cardinality(faltam) > 0 THEN
    RAISE EXCEPTION 'down da 0030 abortado: papel(éis) ausente(s): %', array_to_string(faltam, ', ')
      USING ERRCODE = 'undefined_object';
  END IF;
END $$;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM eventos.seed_item WHERE removido_em IS NULL) THEN
    RAISE EXCEPTION 'seed_item ainda tem linhas semeadas não removidas; rode a limpeza antes' USING ERRCODE = '55000';
  END IF;
END $$;
-- Migrador CREATEROLE sem superusuário: DROP FUNCTION e DROP OWNED exigem os privilégios do dono (INHERIT). Associação temporária, na mesma transação; o DROP ROLE ao final a leva embora e um ROLLBACK a desfaz.
GRANT app_eventos_seed TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
GRANT app_eventos_seed_precheck TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
DO $$
DECLARE politica record;
BEGIN
  FOR politica IN SELECT tablename, policyname FROM pg_catalog.pg_policies WHERE schemaname = 'eventos' AND policyname LIKE 'app_eventos_seed\_%' LOOP
    EXECUTE format('DROP POLICY %I ON eventos.%I', politica.policyname, politica.tablename);
  END LOOP;
END $$;
DROP FUNCTION IF EXISTS eventos.seed_precheck();
DROP POLICY IF EXISTS seed_item_leitura_app ON eventos.seed_item;
REVOKE SELECT ON eventos.seed_item FROM app_eventos, app_eventos_worker;
DROP TABLE eventos.seed_item;
REVOKE ALL ON ALL TABLES IN SCHEMA eventos FROM app_eventos_seed;
REVOKE ALL ON SCHEMA eventos FROM app_eventos_seed;
REVOKE EXECUTE ON FUNCTION public.uuid_v7() FROM app_eventos_seed;
DROP OWNED BY app_eventos_seed;
DROP ROLE app_eventos_seed;
-- Dono da pré-checagem: DROP OWNED também retira os GRANTs e as políticas que o GH deu em core/sensivel (o arquivo .down do GH faz o mesmo de forma explícita).
REVOKE ALL ON ALL TABLES IN SCHEMA eventos FROM app_eventos_seed_precheck;
REVOKE ALL ON SCHEMA eventos FROM app_eventos_seed_precheck;
DROP OWNED BY app_eventos_seed_precheck;
DROP ROLE app_eventos_seed_precheck;
