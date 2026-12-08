-- DESFAZER: remove a função de nascimento e foto. Não perde dado (nenhuma tabela é tocada).
-- Ordem segura: primeiro tirar o consumo no Eventos (deploy do app sem a chamada), depois rodar isto.
-- Se o app ainda chamar a função, o Meu cadastro passa a falhar nessa consulta.
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP FUNCTION IF EXISTS core.meu_nascimento_e_foto();
COMMIT;
-- Conferência: deve devolver 0.
SELECT count(*) AS funcoes_restantes
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'core' AND p.proname = 'meu_nascimento_e_foto';
