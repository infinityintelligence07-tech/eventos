-- docs/gh-proposta-editar-meu-cadastro.down.sql  (ADR 0015)
-- DESFAZER: remove core.editar_meu_contato, as 5 policies do dono dedicado e, se nada mais depender dele, o papel
--   gh_dono_editar_meu_contato (nome provisório, do Dados). Não perde dado: o que o staff já gravou continua em core.pessoa.
-- Ordem segura: primeiro desligar a edição do grupo B no Eventos (flag ou deploy sem a chamada); depois rodar isto.
-- Se o app ainda chamar a função, o salvar do grupo B falha fechado (mensagem "indisponível"), sem gravar nada.
-- O papel é removido junto. Se ele for dono de algum objeto (não deveria: o papel não é compartilhado com o 0016), o
--   DROP ROLE falha e nada é desfeito. Não mexe no papel do dono de eventos.sincronizar_colaborador (ADR 0016).
-- Produção só com OK do usuário, pelo conector Supabase, com registro (quem, quando, sha256).
BEGIN;
SET LOCAL lock_timeout = '5s';
DROP FUNCTION IF EXISTS core.editar_meu_contato(text[], text, text, text, text, text, text, text, text);

DROP POLICY IF EXISTS editar_meu_contato_dono_select ON core.pessoa;
DROP POLICY IF EXISTS editar_meu_contato_dono_update ON core.pessoa;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'core' AND table_name = 'usuario') THEN
    DROP POLICY IF EXISTS editar_meu_contato_dono_select ON core.usuario;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'eventos' AND table_name = 'pessoa_evento') THEN
    DROP POLICY IF EXISTS editar_meu_contato_dono_select ON eventos.pessoa_evento;
    DROP POLICY IF EXISTS editar_meu_contato_dono_lock ON eventos.pessoa_evento;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'gh_dono_editar_meu_contato') THEN
    -- Revoga os grants (por coluna e de schema) do papel. Não remove objetos de que ele seja dono: se for dono de algum,
    -- o DROP ROLE abaixo falha e a transação inteira desfaz (o papel NÃO é compartilhado com o 0016).
    EXECUTE 'DROP OWNED BY gh_dono_editar_meu_contato';
    EXECUTE 'DROP ROLE gh_dono_editar_meu_contato';
  END IF;
END $$;
COMMIT;

-- Conferência: as três devem devolver 0.
SELECT count(*) AS funcoes_restantes
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'core' AND p.proname = 'editar_meu_contato';
SELECT count(*) AS policies_do_dono_restantes
  FROM pg_catalog.pg_policy WHERE polname LIKE 'editar\_meu\_contato\_dono\_%';
SELECT count(*) AS papel_dono_restante
  FROM pg_catalog.pg_roles WHERE rolname = 'gh_dono_editar_meu_contato';
