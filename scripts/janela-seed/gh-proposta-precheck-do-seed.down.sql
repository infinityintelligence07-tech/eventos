-- Reverte gh-proposta-precheck-do-seed.sql (políticas e GRANTs de coluna/schema dados a app_eventos_seed_precheck em core/sensivel).
-- Ordem da reversão: este arquivo ANTES do .down da 0030.
-- Tolerante (C1-2-C): se app_eventos_seed_precheck já não existe, avisa e não faz nada (sem erro).
-- Sem checagem de atributos aqui (C1-2-B é do up): o .down precisa poder retirar grants de um papel plantado.
-- Fail closed (C1-2-D): antes de cada DROP POLICY, aborta se existir política de mesmo nome que não seja só para app_eventos_seed_precheck.
-- Não faz nada na 0030.
DO $$
DECLARE t text; papel oid;
BEGIN
  papel := to_regrole('app_eventos_seed_precheck');
  IF papel IS NULL THEN
    RAISE NOTICE 'down do GH: papel app_eventos_seed_precheck não existe; nada a reverter (no-op)';
    RETURN;
  END IF;
  FOREACH t IN ARRAY ARRAY['core.pessoa','core.notificacao','sensivel.pessoa_dado_sensivel','sensivel.pessoa_dados_bancarios','sensivel.pessoa_documento'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_policy p
                WHERE p.polrelid = t::regclass AND p.polname = 'app_eventos_seed_precheck_select'
                  AND p.polroles IS DISTINCT FROM ARRAY[papel]) THEN
      RAISE EXCEPTION 'down do GH abortado: a política app_eventos_seed_precheck_select em % não é só de app_eventos_seed_precheck; nada foi removido', t
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['core.pessoa','core.notificacao','sensivel.pessoa_dado_sensivel','sensivel.pessoa_dados_bancarios','sensivel.pessoa_documento'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS app_eventos_seed_precheck_select ON %s', t);
    EXECUTE format('REVOKE ALL ON %s FROM app_eventos_seed_precheck', t);
  END LOOP;
  REVOKE ALL ON SCHEMA core, sensivel FROM app_eventos_seed_precheck;
END $$;
