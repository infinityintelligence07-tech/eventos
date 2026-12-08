-- =====================================================================================
-- docs/gh-proposta-meu-nascimento-e-foto.sql
-- Proposta aprovada pelo Arquiteto (C2, C5, C6) e pela Segurança (com condições) de função no iam-pessoas
-- (banco do GH) para o Meu cadastro do Eventos: nascimento e foto SÓ da própria pessoa.
-- NÃO é migration do Eventos e não roda no deploy. Produção só com o OK final do usuário, via
-- apply_migration do conector Supabase (nome eventos_meu_nascimento_e_foto, arquivo -aplicar-conector),
-- seguida da seção VERIFICAR. Testes locais: nascimento-foto-testes-local.sh (PG17 descartável, seed sintético).
-- =====================================================================================

-- ======================== APLICAR ========================
-- APLICAR: nascimento e foto da própria pessoa para o Meu cadastro do Eventos (iam-pessoas, opção ii).
-- SÓ EXECUTAR COM O OK FINAL DO USUÁRIO, repassado pelo Maestro com a frase e o horário.
-- CAMINHO DE PRODUÇÃO: nascimento-foto-aplicar-conector.sql, uso exclusivo via apply_migration do conector
--   (nome eventos_meu_nascimento_e_foto); nunca em autocommit/psql. Este arquivo (com BEGIN/COMMIT) é o caminho manual.
--   Os dois têm o mesmo corpo; a única diferença são as linhas BEGIN; e COMMIT;.
-- Tudo numa única transação: se a pré-checagem ou qualquer comando falhar, nada fica aplicado.
-- Não altera tabela, coluna nem grant de coluna. Não registra nada no drizzle do GH (aplicado fora do GH-System).
-- Consumo (C2, referência para o Dev): na MESMA transação explícita do pool de leitura, dois comandos:
--   BEGIN; SELECT set_config('app.usuario_id', $1, true); SELECT data_nascimento, foto FROM core.meu_nascimento_e_foto(); COMMIT;
--   $1 = core.usuario.id resolvido a partir da sessão (staffDaIdentidade). is_local=true: o valor morre no fim da transação e não vaza no pooler.
--   Nunca num único statement: a ordem de avaliação não é garantida.
-- DÍVIDA (C6): o dono da função é herdado do dono de core.pessoa (em produção, provavelmente postgres).
--   O ideal registrado é um papel dedicado NOLOGIN, dono só desta função, com SELECT apenas em
--   core.pessoa(usuario_id, data_nascimento, foto, ativo, deleted_at) e core.usuario(id, ativo, deleted_at) e policy própria.
--   Comportamento com FORCE RLS: dono superuser ou BYPASSRLS ignora RLS; dono comum com FORCE e sem policy => 0 linhas (falha fechada).
-- Desfazer: nascimento-foto-desfazer.sql. Locks: só catálogo (pg_proc); nenhum lock em core.pessoa/core.usuario.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- 1) Pré-checagem: o catálogo precisa estar como esperado; senão aborta.
DO $$
DECLARE faltando text;
BEGIN
  SELECT string_agg(x.tab || '.' || x.col, ', ') INTO faltando
    FROM (VALUES ('pessoa','usuario_id'),('pessoa','data_nascimento'),('pessoa','foto'),
                 ('pessoa','ativo'),('pessoa','deleted_at'),
                 ('usuario','id'),('usuario','ativo'),('usuario','deleted_at')) AS x(tab, col)
   WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c
                      WHERE c.table_schema = 'core' AND c.table_name = x.tab AND c.column_name = x.col);
  IF faltando IS NOT NULL THEN
    RAISE EXCEPTION 'Pré-checagem falhou: faltam colunas em core: %', faltando;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos_leitura') THEN
    RAISE EXCEPTION 'Pré-checagem falhou: papel app_eventos_leitura não existe';
  END IF;
END $$;

-- 2) Função: só devolve a pessoa ligada a app.usuario_id (setting de transação gravado pelo app).
CREATE OR REPLACE FUNCTION core.meu_nascimento_e_foto()
RETURNS TABLE (data_nascimento date, foto text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT p.data_nascimento, p.foto
    FROM core.pessoa p
    JOIN core.usuario u ON u.id = p.usuario_id
   WHERE u.id = (
           SELECT CASE
                    WHEN pg_catalog.current_setting('app.usuario_id', true)
                         ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                    THEN pg_catalog.current_setting('app.usuario_id', true)::uuid
                    ELSE NULL
                  END
         )
     AND p.ativo
     AND p.deleted_at IS NULL
     AND u.ativo
     AND u.deleted_at IS NULL
$$;

COMMENT ON FUNCTION core.meu_nascimento_e_foto() IS
  'Nascimento e foto (URL) da pessoa do usuário em app.usuario_id. Só para o Meu cadastro do Eventos. Identidade gravada pelo app: protege contra leitura acidental, não contra código malicioso no app.';

-- 3) Dono = dono de core.pessoa (o definer lê com os direitos dele).
DO $$
DECLARE dono name;
BEGIN
  SELECT r.rolname INTO dono
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
   WHERE n.nspname = 'core' AND c.relname = 'pessoa';
  EXECUTE format('ALTER FUNCTION core.meu_nascimento_e_foto() OWNER TO %I', dono);
END $$;

-- 4) Grant mínimo. Supabase concede EXECUTE a anon/authenticated/service_role por default privileges: revogar explicitamente.
REVOKE ALL ON FUNCTION core.meu_nascimento_e_foto() FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','app_eventos','app_eventos_worker','app_eventos_copia'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION core.meu_nascimento_e_foto() FROM %I', r);
    END IF;
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION core.meu_nascimento_e_foto() TO app_eventos_leitura;

COMMIT;

-- ======================== DESFAZER ========================
-- COMENTADO de propósito: rodar o arquivo inteiro não pode desfazer o que acabou de aplicar.
-- Para desfazer, use gh-proposta-meu-nascimento-e-foto.down.sql (= nascimento-foto-desfazer.sql).
-- -- DESFAZER: remove a função de nascimento e foto. Não perde dado (nenhuma tabela é tocada).
-- -- Ordem segura: primeiro tirar o consumo no Eventos (deploy do app sem a chamada), depois rodar isto.
-- -- Se o app ainda chamar a função, o Meu cadastro passa a falhar nessa consulta.
-- BEGIN;
-- SET LOCAL lock_timeout = '5s';
-- DROP FUNCTION IF EXISTS core.meu_nascimento_e_foto();
-- COMMIT;
-- -- Conferência: deve devolver 0.
-- SELECT count(*) AS funcoes_restantes
--   FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
--  WHERE n.nspname = 'core' AND p.proname = 'meu_nascimento_e_foto';

-- ======================== VERIFICAR (pós-aplicação, só catálogo) ========================
-- VERIFICAR após aplicar. Só catálogo: não lê nem chama a função, nenhum dado pessoal.
-- Esperado indicado em cada linha. Qualquer divergência = rodar nascimento-foto-desfazer.sql e reportar.

-- V1) Função existe, é SECURITY DEFINER, STABLE, search_path fixo, dono = dono de core.pessoa.
SELECT p.oid::regprocedure                           AS funcao,          -- core.meu_nascimento_e_foto()
       p.prosecdef                                   AS security_definer, -- true
       p.provolatile                                 AS volatilidade,     -- s
       p.proconfig                                   AS config,           -- {search_path=pg_catalog, pg_temp}
       pg_catalog.pg_get_userbyid(p.proowner)        AS dono_funcao,
       (SELECT pg_catalog.pg_get_userbyid(c.relowner) FROM pg_catalog.pg_class c
         WHERE c.oid = 'core.pessoa'::regclass)      AS dono_pessoa       -- igual a dono_funcao
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'core' AND p.proname = 'meu_nascimento_e_foto';

-- V2 = teste (d): EXECUTE só para app_eventos_leitura.
SELECT r.rolname,
       pg_catalog.has_function_privilege(r.rolname, 'core.meu_nascimento_e_foto()', 'EXECUTE') AS pode_executar
  FROM pg_catalog.pg_roles r
 WHERE r.rolname IN ('app_eventos_leitura','app_eventos','app_eventos_worker','app_eventos_copia',
                     'anon','authenticated','service_role')
 ORDER BY r.rolname;
-- Esperado: true só em app_eventos_leitura; false em todos os outros.

-- V3 = teste (e): grants de coluna continuam fechados (nada mudou nas colunas).
SELECT r.rolname, x.col,
       pg_catalog.has_column_privilege(r.rolname, 'core.pessoa', x.col, 'SELECT') AS select_coluna
  FROM pg_catalog.pg_roles r
 CROSS JOIN (VALUES ('data_nascimento'),('foto')) AS x(col)
 WHERE r.rolname IN ('app_eventos_leitura','app_eventos','app_eventos_worker','app_eventos_copia')
 ORDER BY r.rolname, x.col;
-- Esperado: false em todas as 8 linhas.

-- V4 = teste (f): PUBLIC sem EXECUTE (ACL explícita, sem entrada de grantee 0).
SELECT p.proacl                                                    AS acl,
       EXISTS (SELECT 1 FROM pg_catalog.aclexplode(p.proacl) a
                WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS public_executa -- false
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'core' AND p.proname = 'meu_nascimento_e_foto';
-- Esperado: acl não nula, com só o dono e app_eventos_leitura=X; public_executa = false.

-- V5) Nada além da função mudou: RLS de core.pessoa igual ao de antes (on, sem FORCE).
SELECT c.relrowsecurity AS rls_on, c.relforcerowsecurity AS rls_force   -- true, false (igual ao catálogo de 08/12)
  FROM pg_catalog.pg_class c WHERE c.oid = 'core.pessoa'::regclass;

-- V6) Dono da função x RLS (C5/C6): explica se FORCE RLS em core.pessoa afetaria a função.
SELECT r.rolname AS dono, r.rolsuper AS superuser, r.rolbypassrls AS bypassrls,
       c.relforcerowsecurity AS pessoa_force_rls
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
  JOIN pg_catalog.pg_class c ON c.oid = 'core.pessoa'::regclass
 WHERE p.oid = 'core.meu_nascimento_e_foto()'::regprocedure;
-- Leitura: superuser ou bypassrls = true => a função ignora RLS (comportamento atual esperado).
-- Se ambos false e alguém ligar FORCE RLS sem policy para o dono => a função devolve 0 linhas (falha fechada).

-- V7) TODOS os papéis com EXECUTE na função, pela ACL (não só os conhecidos).
SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END AS papel,
       pg_catalog.pg_get_userbyid(a.grantor) AS concedido_por, a.is_grantable
  FROM pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
 WHERE p.oid = 'core.meu_nascimento_e_foto()'::regprocedure AND a.privilege_type = 'EXECUTE'
 ORDER BY 1;
-- Esperado: exatamente 2 linhas: o dono (mesmo de V1) e app_eventos_leitura. Qualquer outra = desfazer e reportar.

-- V8) Papéis NÃO superuser com EXECUTE efetivo (inclui herança por membership).
SELECT r.rolname, r.rolinherit
  FROM pg_catalog.pg_roles r
 WHERE NOT r.rolsuper
   AND pg_catalog.has_function_privilege(r.oid, 'core.meu_nascimento_e_foto()'::regprocedure, 'EXECUTE')
 ORDER BY 1;
-- Esperado: o dono, app_eventos_leitura e, se houver, papéis membros deles (listar e justificar cada um no registro).
