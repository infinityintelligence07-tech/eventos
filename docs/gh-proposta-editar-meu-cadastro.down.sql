-- docs/gh-proposta-editar-meu-cadastro.down.sql  (ADR 0015)
-- DESFAZER: remove core.editar_meu_contato, as 5 policies do dono dedicado e, se nada mais depender dele, o papel
--   gh_dono_editar_meu_contato (nome provisório, do Dados). Não perde dado: o que o staff já gravou continua em core.pessoa.
-- Ordem segura: primeiro desligar a edição do grupo B no Eventos (flag ou deploy sem a chamada); depois rodar isto.
-- Se o app ainda chamar a função, o salvar do grupo B falha fechado (mensagem "indisponível"), sem gravar nada.
-- O papel é removido junto. Se ele for dono de algum objeto (não deveria: o papel não é compartilhado com o 0016), o
--   DROP ROLE falha e nada é desfeito. Não mexe no papel do dono de eventos.sincronizar_colaborador (ADR 0016).
-- Aplicável por não superusuário com CREATEROLE (achado do Dados, 08/12/2026): a função é do dono dedicado, então o DROP FUNCTION
--   roda com SET ROLE nele. O PG16+ dá a quem criou o papel ADMIN OPTION, mas não SET; se faltar a opção SET (ex.: o papel foi
--   criado por superusuário e o .down roda como postgres do Supabase), ela é concedida aqui (exige ADMIN OPTION) e revogada no fim.
--   Sem nenhum ALTER ROLE.
-- Produção só com OK do usuário, pelo conector Supabase, com registro (quem, quando, sha256).
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Opção SET para quem aplica, só se faltar e só se quem aplica puder concedê-la (superusuário ou ADMIN OPTION sobre o dono).
-- Temporária: revogada antes do COMMIT (só se foi este arquivo que a concedeu).
SELECT pg_catalog.set_config('gh.set_concedido_0015', 'false', true);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'gh_dono_editar_meu_contato')
     AND NOT pg_catalog.pg_has_role(current_user, 'gh_dono_editar_meu_contato', 'SET')
     AND (EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND rolsuper)
          OR pg_catalog.pg_has_role(current_user, 'gh_dono_editar_meu_contato', 'MEMBER WITH ADMIN OPTION')) THEN
    EXECUTE 'GRANT gh_dono_editar_meu_contato TO CURRENT_USER WITH SET TRUE, INHERIT FALSE';
    PERFORM pg_catalog.set_config('gh.set_concedido_0015', 'true', true);
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'core' AND p.proname = 'editar_meu_contato') THEN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'gh_dono_editar_meu_contato')
       AND (SELECT pg_catalog.pg_get_userbyid(p.proowner) FROM pg_catalog.pg_proc p
              JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'core' AND p.proname = 'editar_meu_contato' LIMIT 1) = 'gh_dono_editar_meu_contato' THEN
      EXECUTE 'SET LOCAL ROLE gh_dono_editar_meu_contato';
    END IF;
    EXECUTE 'DROP FUNCTION IF EXISTS core.editar_meu_contato(text[], text, text, text, text, text, text, text, text)';
    EXECUTE 'RESET ROLE';
  END IF;
END $$;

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
    -- Revoga os grants (por coluna e de schema) que quem aplica concedeu ao papel. Não se usa DROP OWNED BY: ele exige os
    -- privilégios do papel e falha para não superusuário. Se o papel for dono de algum objeto, o DROP ROLE abaixo falha e a
    -- transação inteira desfaz (o papel NÃO é compartilhado com o 0016).
    EXECUTE 'REVOKE ALL ON SCHEMA core, eventos FROM gh_dono_editar_meu_contato';
    EXECUTE 'REVOKE ALL ON core.pessoa, core.usuario, eventos.pessoa_evento FROM gh_dono_editar_meu_contato';
    -- Grants POR COLUNA não saem com o REVOKE de tabela: revogar coluna a coluna.
    EXECUTE 'REVOKE ALL (id, usuario_id, nome_completo, nome_social, email, telefone, ativo, deleted_at, atualizado_em) ON core.pessoa FROM gh_dono_editar_meu_contato';
    EXECUTE 'REVOKE ALL (id, ativo, deleted_at) ON core.usuario FROM gh_dono_editar_meu_contato';
    EXECUTE 'REVOKE ALL (pessoa_id) ON eventos.pessoa_evento FROM gh_dono_editar_meu_contato';
    EXECUTE 'DROP ROLE gh_dono_editar_meu_contato';
  END IF;
END $$;
-- Revoga a opção SET temporária (só se foi este arquivo que a concedeu). Se o papel já foi removido, não há o que revogar.
DO $$
BEGIN
  IF pg_catalog.current_setting('gh.set_concedido_0015', true) = 'true'
     AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'gh_dono_editar_meu_contato') THEN
    EXECUTE 'REVOKE gh_dono_editar_meu_contato FROM CURRENT_USER GRANTED BY CURRENT_USER';   -- só a concessão feita por quem aplica; a ADMIN automática (bootstrap) fica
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
