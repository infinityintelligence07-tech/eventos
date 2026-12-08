-- =====================================================================================
-- docs/gh-proposta-editar-meu-cadastro.sql
-- PROPOSTA do Arquiteto (ADR 0015), ainda SEM revisão do Dados (dono do SQL) e da Segurança.
-- Função no iam-pessoas (banco do GH) para o Meu cadastro do Eventos: o staff edita o PRÓPRIO contato
-- (nome_completo, nome_social, email de contato, telefone) em core.pessoa. Não mexe em core.usuario (login).
-- NÃO é migration do Eventos e não roda no deploy. Produção só com o OK explícito do usuário, via
-- apply_migration do conector Supabase (nome sugerido eventos_editar_meu_contato, arquivo -aplicar-conector
-- extraído pelo Dados), seguida da seção VERIFICAR e do registro de aplicação (quem, quando, sha256).
-- Testes: só no eventos_local (127.0.0.1:55432), seed sintético.
-- =====================================================================================

-- ======================== APLICAR ========================
-- Consumo (referência para o Dev), na MESMA transação de escrita do caso de uso (transacao(), papel app_eventos):
--   1º comando (o que já existe, agora com a identidade junto, sem ida a mais):
--     SELECT set_config('statement_timeout', '15s', true), set_config('app.usuario_id', $1, true);
--   depois, num comando próprio (nunca no mesmo statement do set_config):
--     SELECT resultado, campos FROM core.editar_meu_contato($alterar, $novos..., $antes...);
--   $1 = core.usuario.id resolvido a partir da sessão (staffDaIdentidade), tipado UsuarioIdDaSessao. is_local=true.
-- Semântica:
--   - p_alterar: só os campos que o staff mudou (PATCH). Os outros não são tocados.
--   - p_antes_*: o valor que a tela mostrou. Divergiu do banco => 'CONFLITO' e nada é gravado (o app devolve 409).
--   - Identidade ausente/inválida, pessoa/usuário inativo ou sem pessoa_evento => 'SEM_PESSOA' (falha fechada).
--   - Nome completo vazio é recusado; nome social, e-mail e telefone vazios viram NULL.
--   - Telefone chega normalizado pelo app em E.164: BR sem DDI recebe +55; estrangeiro só é aceito se já vier em
--     E.164 válido com "+". Aqui só se confere o formato geral (sem exigir 55); estrangeiro válido não é recusado.
--   - Mensagens de erro nunca trazem o valor recebido (LGPD; nada de dado pessoal em log).
-- DÍVIDA (C6 do ADR 0014, repetida): dono herdado de core.pessoa (em produção, postgres com BYPASSRLS).
--   Dono comum com FORCE RLS e sem policy => o SELECT ... FOR UPDATE não acha a linha => 'SEM_PESSOA' (falha fechada).
-- Desfazer: gh-proposta-editar-meu-cadastro.down.sql. Locks: catálogo (pg_proc); nenhum lock de tabela ao aplicar.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- 1) Pré-checagem: o catálogo precisa estar como esperado; senão aborta.
DO $$
DECLARE faltando text;
BEGIN
  SELECT string_agg(x.tab || '.' || x.col, ', ') INTO faltando
    FROM (VALUES ('core','pessoa','id'),('core','pessoa','usuario_id'),('core','pessoa','nome_completo'),
                 ('core','pessoa','nome_social'),('core','pessoa','email'),('core','pessoa','telefone'),
                 ('core','pessoa','ativo'),('core','pessoa','deleted_at'),('core','pessoa','atualizado_em'),
                 ('core','usuario','id'),('core','usuario','ativo'),('core','usuario','deleted_at'),
                 ('eventos','pessoa_evento','pessoa_id')) AS x(sch, tab, col)
   WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c
                      WHERE c.table_schema = x.sch AND c.table_name = x.tab AND c.column_name = x.col);
  IF faltando IS NOT NULL THEN
    RAISE EXCEPTION 'Pré-checagem falhou: faltam colunas: %', faltando;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos') THEN
    RAISE EXCEPTION 'Pré-checagem falhou: papel app_eventos não existe';
  END IF;
END $$;

-- 2) Função: altera só a pessoa ligada a app.usuario_id (setting de transação gravado pelo app).
CREATE OR REPLACE FUNCTION core.editar_meu_contato(
  p_alterar             text[],
  p_nome_completo       text DEFAULT NULL,
  p_nome_social         text DEFAULT NULL,
  p_email               text DEFAULT NULL,
  p_telefone            text DEFAULT NULL,
  p_antes_nome_completo text DEFAULT NULL,
  p_antes_nome_social   text DEFAULT NULL,
  p_antes_email         text DEFAULT NULL,
  p_antes_telefone      text DEFAULT NULL)
RETURNS TABLE (resultado text, campos text[])
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_bruto   text := pg_catalog.current_setting('app.usuario_id', true);
  v_usuario uuid;
  v_id      uuid;
  v_nc      text;
  v_ns      text;
  v_em      text;
  v_tel     text;
  n_nc      text;
  n_ns      text;
  n_em      text;
  n_tel     text;
  v_campos  text[] := ARRAY[]::text[];
BEGIN
  IF v_bruto IS NULL
     OR v_bruto !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN QUERY SELECT 'SEM_PESSOA'::text, ARRAY[]::text[];
    RETURN;
  END IF;
  v_usuario := v_bruto::uuid;

  IF p_alterar IS NULL OR pg_catalog.cardinality(p_alterar) = 0
     OR NOT (p_alterar <@ ARRAY['nome_completo','nome_social','email','telefone']::text[]) THEN
    RAISE EXCEPTION 'lista de campos inválida' USING ERRCODE = '22023';
  END IF;

  SELECT p.id, p.nome_completo, p.nome_social, p.email, p.telefone
    INTO v_id, v_nc, v_ns, v_em, v_tel
    FROM core.pessoa p
    JOIN core.usuario u ON u.id = p.usuario_id
   WHERE u.id = v_usuario
     AND p.ativo AND p.deleted_at IS NULL
     AND u.ativo AND u.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM eventos.pessoa_evento pe WHERE pe.pessoa_id = p.id)
     FOR UPDATE OF p;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'SEM_PESSOA'::text, ARRAY[]::text[];
    RETURN;
  END IF;

  -- Concorrência otimista por valor (compare-and-set), só nos campos enviados.
  IF ('nome_completo' = ANY (p_alterar) AND v_nc  IS DISTINCT FROM p_antes_nome_completo)
  OR ('nome_social'   = ANY (p_alterar) AND v_ns  IS DISTINCT FROM p_antes_nome_social)
  OR ('email'         = ANY (p_alterar) AND v_em  IS DISTINCT FROM p_antes_email)
  OR ('telefone'      = ANY (p_alterar) AND v_tel IS DISTINCT FROM p_antes_telefone) THEN
    RETURN QUERY SELECT 'CONFLITO'::text, ARRAY[]::text[];
    RETURN;
  END IF;

  -- Normalização de defesa (o app já normalizou; aqui garante a regra mesmo se o app falhar).
  n_nc  := pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_nome_completo, '')), '\s+', ' ', 'g');
  n_ns  := NULLIF(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_nome_social, '')), '\s+', ' ', 'g'), '');
  n_em  := NULLIF(pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, ''))), '');
  n_tel := NULLIF(pg_catalog.btrim(coalesce(p_telefone, '')), '');

  IF 'nome_completo' = ANY (p_alterar) AND (n_nc = '' OR pg_catalog.length(n_nc) > 200) THEN
    RAISE EXCEPTION 'nome completo vazio ou longo demais' USING ERRCODE = '22023';
  END IF;
  IF 'nome_social' = ANY (p_alterar) AND n_ns IS NOT NULL AND pg_catalog.length(n_ns) > 200 THEN
    RAISE EXCEPTION 'nome social longo demais' USING ERRCODE = '22023';
  END IF;
  IF 'email' = ANY (p_alterar) AND n_em IS NOT NULL
     AND (pg_catalog.length(n_em) > 254 OR n_em !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN
    RAISE EXCEPTION 'e-mail fora do formato' USING ERRCODE = '22023';
  END IF;
  IF 'telefone' = ANY (p_alterar) AND n_tel IS NOT NULL AND n_tel !~ '^\+[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'telefone fora do formato E.164' USING ERRCODE = '22023';
  END IF;

  IF 'nome_completo' = ANY (p_alterar) AND n_nc  IS DISTINCT FROM v_nc  THEN v_campos := v_campos || 'nome_completo'::text; END IF;
  IF 'nome_social'   = ANY (p_alterar) AND n_ns  IS DISTINCT FROM v_ns  THEN v_campos := v_campos || 'nome_social'::text;   END IF;
  IF 'email'         = ANY (p_alterar) AND n_em  IS DISTINCT FROM v_em  THEN v_campos := v_campos || 'email'::text;         END IF;
  IF 'telefone'      = ANY (p_alterar) AND n_tel IS DISTINCT FROM v_tel THEN v_campos := v_campos || 'telefone'::text;      END IF;

  IF pg_catalog.cardinality(v_campos) = 0 THEN
    RETURN QUERY SELECT 'OK'::text, v_campos;
    RETURN;
  END IF;

  UPDATE core.pessoa p
     SET nome_completo = CASE WHEN 'nome_completo' = ANY (v_campos) THEN n_nc  ELSE p.nome_completo END,
         nome_social   = CASE WHEN 'nome_social'   = ANY (v_campos) THEN n_ns  ELSE p.nome_social   END,
         email         = CASE WHEN 'email'         = ANY (v_campos) THEN n_em  ELSE p.email         END,
         telefone      = CASE WHEN 'telefone'      = ANY (v_campos) THEN n_tel ELSE p.telefone      END,
         atualizado_em = pg_catalog.now()
   WHERE p.id = v_id;

  RETURN QUERY SELECT 'OK'::text, v_campos;
END
$$;

COMMENT ON FUNCTION core.editar_meu_contato(text[], text, text, text, text, text, text, text, text) IS
  'Meu cadastro do Eventos: o staff altera o próprio contato (nome completo, nome social, e-mail de contato, telefone) na pessoa do usuário em app.usuario_id. Não toca core.usuario. Identidade gravada pelo app: protege contra escrita acidental em terceiro, não contra código malicioso no app. ADR 0015.';

-- 3) Dono = dono de core.pessoa (o definer escreve com os direitos dele).
DO $$
DECLARE dono name;
BEGIN
  SELECT r.rolname INTO dono
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_roles r ON r.oid = c.relowner
   WHERE n.nspname = 'core' AND c.relname = 'pessoa';
  EXECUTE format('ALTER FUNCTION core.editar_meu_contato(text[], text, text, text, text, text, text, text, text) OWNER TO %I', dono);
END $$;

-- 4) Grant mínimo: EXECUTE só para o papel de escrita do Eventos. Supabase concede EXECUTE por default privileges: revogar.
REVOKE ALL ON FUNCTION core.editar_meu_contato(text[], text, text, text, text, text, text, text, text) FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','app_eventos_leitura','app_eventos_worker','app_eventos_copia'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION core.editar_meu_contato(text[], text, text, text, text, text, text, text, text) FROM %I', r);
    END IF;
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION core.editar_meu_contato(text[], text, text, text, text, text, text, text, text) TO app_eventos;

COMMIT;

-- ======================== DESFAZER ========================
-- COMENTADO de propósito: rodar o arquivo inteiro não pode desfazer o que acabou de aplicar.
-- Para desfazer, use gh-proposta-editar-meu-cadastro.down.sql.
-- -- DESFAZER: remove a função de edição do contato. Não perde dado: o que o staff já gravou fica em core.pessoa.
-- -- Ordem segura: primeiro desligar a edição do grupo B no Eventos (flag/deploy sem a chamada), depois rodar isto.
-- BEGIN;
-- SET LOCAL lock_timeout = '5s';
-- DROP FUNCTION IF EXISTS core.editar_meu_contato(text[], text, text, text, text, text, text, text, text);
-- COMMIT;
-- -- Conferência: deve devolver 0.
-- SELECT count(*) AS funcoes_restantes
--   FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
--  WHERE n.nspname = 'core' AND p.proname = 'editar_meu_contato';

-- ======================== VERIFICAR (pós-aplicação, só catálogo) ========================
-- Só catálogo: não chama a função, não lê dado pessoal. Qualquer divergência = rodar o .down e reportar.

-- V1) Função existe, SECURITY DEFINER, VOLATILE, search_path fixo, dono = dono de core.pessoa.
SELECT p.oid::regprocedure                           AS funcao,
       p.prosecdef                                   AS security_definer, -- true
       p.provolatile                                 AS volatilidade,     -- v
       p.proconfig                                   AS config,           -- {search_path=pg_catalog, pg_temp}
       pg_catalog.pg_get_userbyid(p.proowner)        AS dono_funcao,
       (SELECT pg_catalog.pg_get_userbyid(c.relowner) FROM pg_catalog.pg_class c
         WHERE c.oid = 'core.pessoa'::regclass)      AS dono_pessoa       -- igual a dono_funcao
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'core' AND p.proname = 'editar_meu_contato';
-- Esperado: exatamente 1 linha (sem sobrecarga).

-- V2) EXECUTE só para app_eventos.
SELECT r.rolname,
       pg_catalog.has_function_privilege(r.rolname,
         'core.editar_meu_contato(text[], text, text, text, text, text, text, text, text)', 'EXECUTE') AS pode_executar
  FROM pg_catalog.pg_roles r
 WHERE r.rolname IN ('app_eventos','app_eventos_leitura','app_eventos_worker','app_eventos_copia',
                     'anon','authenticated','service_role')
 ORDER BY r.rolname;
-- Esperado: true só em app_eventos.

-- V3) Nenhum papel do Eventos ganhou UPDATE de coluna em core.pessoa (a escrita é só pela função).
SELECT r.rolname, x.col,
       pg_catalog.has_column_privilege(r.rolname, 'core.pessoa', x.col, 'UPDATE') AS update_coluna
  FROM pg_catalog.pg_roles r
 CROSS JOIN (VALUES ('nome_completo'),('nome_social'),('email'),('telefone'),('atualizado_em')) AS x(col)
 WHERE r.rolname IN ('app_eventos','app_eventos_leitura','app_eventos_worker','app_eventos_copia')
 ORDER BY r.rolname, x.col;
-- Esperado: false nas 20 linhas.

-- V4) PUBLIC sem EXECUTE (ACL explícita).
SELECT p.proacl AS acl,
       EXISTS (SELECT 1 FROM pg_catalog.aclexplode(p.proacl) a
                WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS public_executa -- false
  FROM pg_catalog.pg_proc p
 WHERE p.oid = 'core.editar_meu_contato(text[], text, text, text, text, text, text, text, text)'::regprocedure;

-- V5) RLS de core.pessoa igual ao de antes (on, sem FORCE) e nenhuma policy nova de UPDATE.
SELECT c.relrowsecurity AS rls_on, c.relforcerowsecurity AS rls_force,           -- true, false
       (SELECT count(*) FROM pg_catalog.pg_policy pol
         WHERE pol.polrelid = c.oid AND pol.polcmd IN ('w','*')) AS policies_update -- 0
  FROM pg_catalog.pg_class c WHERE c.oid = 'core.pessoa'::regclass;

-- V6) Dono da função x RLS (dívida C6).
SELECT r.rolname AS dono, r.rolsuper AS superuser, r.rolbypassrls AS bypassrls,
       c.relforcerowsecurity AS pessoa_force_rls
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
  JOIN pg_catalog.pg_class c ON c.oid = 'core.pessoa'::regclass
 WHERE p.oid = 'core.editar_meu_contato(text[], text, text, text, text, text, text, text, text)'::regprocedure;
-- superuser ou bypassrls = true => a função ignora RLS (esperado hoje). Ambos false + FORCE sem policy => 'SEM_PESSOA'.

-- V7) TODOS os papéis com EXECUTE, pela ACL.
SELECT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(a.grantee) END AS papel,
       pg_catalog.pg_get_userbyid(a.grantor) AS concedido_por, a.is_grantable
  FROM pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
 WHERE p.oid = 'core.editar_meu_contato(text[], text, text, text, text, text, text, text, text)'::regprocedure
   AND a.privilege_type = 'EXECUTE'
 ORDER BY 1;
-- Esperado: exatamente 2 linhas: o dono e app_eventos.

-- V8) Papéis NÃO superuser com EXECUTE efetivo (inclui herança por membership).
SELECT r.rolname, r.rolinherit
  FROM pg_catalog.pg_roles r
 WHERE NOT r.rolsuper
   AND pg_catalog.has_function_privilege(r.oid,
         'core.editar_meu_contato(text[], text, text, text, text, text, text, text, text)'::regprocedure, 'EXECUTE')
 ORDER BY 1;
-- Esperado: o dono, app_eventos e, se houver, membros deles (listar e justificar cada um no registro).
