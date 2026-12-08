-- docs/gh-proposta-editar-meu-cadastro.down.sql  (ADR 0015)
-- DESFAZER: remove core.editar_meu_contato. Não perde dado: o que o staff já gravou continua em core.pessoa.
-- Ordem segura: primeiro desligar a edição do grupo B no Eventos (flag ou deploy sem a chamada); depois rodar isto.
-- Se o app ainda chamar a função, o salvar do grupo B falha fechado (mensagem "indisponível"), sem gravar nada.
-- Produção só com OK do usuário, pelo conector Supabase, com registro (quem, quando, sha256).
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP FUNCTION IF EXISTS core.editar_meu_contato(text[], text, text, text, text, text, text, text, text);
COMMIT;

-- Conferência: deve devolver 0.
SELECT count(*) AS funcoes_restantes
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'core' AND p.proname = 'editar_meu_contato';
