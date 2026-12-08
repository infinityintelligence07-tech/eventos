-- Desfaz gh-proposta-worker-core.sql. PROPOSTA, NÃO APLICADA. Idempotente.
-- ORDEM: primeiro o .down da migration 0031 do Eventos (remove a função, que é do papel dono). Se a função ainda
-- existir, o DROP ROLE falha ("role ... cannot be dropped because some objects depend on it") e nada é desfeito.
-- O REVOKE defensivo do passo 5 não é revertido: o worker nunca teve escrita em core.usuario/core.pessoa.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT tablename, policyname FROM pg_catalog.pg_policies
            WHERE schemaname = 'core' AND tablename IN ('usuario','pessoa','usuario_perfil','perfil')
              AND policyname LIKE 'eventos_sync_colaborador_%'
  LOOP
    EXECUTE format('DROP POLICY %I ON core.%I', p.policyname, p.tablename);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'eventos_sync_colaborador_dono') THEN
    REVOKE ALL ON core.usuario, core.pessoa, core.usuario_perfil, core.perfil FROM eventos_sync_colaborador_dono;
    REVOKE USAGE ON SCHEMA core FROM eventos_sync_colaborador_dono;
    -- Se a 0031 do Eventos não foi desfeita antes, o DROP ROLE falha (função e grants em eventos dependem do papel)
    -- e a transação inteira desfaz: falha fechada, nada fica pela metade.
    DROP ROLE eventos_sync_colaborador_dono;
  END IF;
END $$;
COMMIT;
