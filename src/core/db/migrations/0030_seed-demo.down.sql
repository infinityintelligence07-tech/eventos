-- Reverte a 0030. Recusa se ainda houver linha semeada não removida (apague antes com demo:limpar).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM eventos.seed_item WHERE removido_em IS NULL) THEN
    RAISE EXCEPTION 'seed_item ainda tem linhas semeadas não removidas; rode a limpeza antes' USING ERRCODE = '55000';
  END IF;
END $$;
DO $$
DECLARE politica record;
BEGIN
  FOR politica IN SELECT tablename, policyname FROM pg_catalog.pg_policies WHERE schemaname = 'eventos' AND policyname LIKE 'app_eventos_seed\_%' LOOP
    EXECUTE format('DROP POLICY %I ON eventos.%I', politica.policyname, politica.tablename);
  END LOOP;
END $$;
-- Leitura do manifesto pelo app/worker: derruba a policy e revoga o SELECT (só dos papéis que existem).
DROP POLICY IF EXISTS seed_item_leitura_app ON eventos.seed_item;
DO $$
DECLARE p text;
BEGIN
  FOREACH p IN ARRAY ARRAY['app_eventos','app_eventos_worker'] LOOP
    IF to_regrole(p) IS NOT NULL THEN
      EXECUTE format('REVOKE SELECT ON eventos.seed_item FROM %I', p);
    END IF;
  END LOOP;
END $$;
DROP TABLE eventos.seed_item;
REVOKE ALL ON ALL TABLES IN SCHEMA eventos FROM app_eventos_seed;
REVOKE ALL ON SCHEMA eventos FROM app_eventos_seed;
REVOKE EXECUTE ON FUNCTION public.uuid_v7() FROM app_eventos_seed;
DROP OWNED BY app_eventos_seed;
DROP ROLE app_eventos_seed;
