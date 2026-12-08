-- =====================================================================================
-- gh-proposta-worker-core.sql — PROPOSTA para o GH-System (dono do schema core). NÃO APLICADA.
-- Autor: Guardião das Tabelas (Dados/DBA do Eventos), 08/12/2026. Revisão: Segurança (separada) e GH.
-- Decisão: C-mínima (gerente, 12:24; parecer da Segurança J1). O worker do Eventos NÃO recebe nada em core.usuario
-- nem core.pessoa: a sincronização de colaboradores passa a ser a função eventos.sincronizar_colaborador
-- (migration 0031 do Eventos), SECURITY DEFINER, cujo dono é o papel abaixo.
-- Aqui (lado GH): o papel dono, os grants por coluna dele em core e as policies RLS só dele. Mais um REVOKE
-- defensivo de escrita do worker em core.usuario/core.pessoa (hoje ele não tem; fica garantido).
-- Índice J4: arquivo separado (gh-proposta-indice-email.sql), CONCURRENTLY, fora de transação.
-- Ordem de deploy: 1) este arquivo  2) índice J4  3) migrations 0030 e 0031 do Eventos  4) PR do job (Dev).
-- Produção só com OK explícito do usuário, via apply_migration do conector, seguido de -verificar.sql e do
-- registro de aplicação (quem, quando, sha256). Desfazer: gh-proposta-worker-core.down.sql (depois do .down da 0031).
-- Idempotente. Sem DROP/RENAME de tabela. Locks: GRANT/REVOKE/CREATE POLICY pegam lock curto em core.usuario,
-- core.pessoa, core.usuario_perfil e core.perfil (ShareRowExclusive/AccessExclusive breve no CREATE POLICY):
-- com lock_timeout 5s, se não conseguir, a transação inteira desfaz sozinha.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- 1) Pré-checagem: colunas e papéis esperados; senão aborta.
DO $$
DECLARE faltando text;
BEGIN
  SELECT string_agg(x.tab || '.' || x.col, ', ') INTO faltando
    FROM (VALUES ('usuario','id'),('usuario','email'),('usuario','telefone'),('usuario','ativo'),('usuario','deleted_at'),
                 ('usuario','criado_em'),('usuario','atualizado_em'),
                 ('pessoa','id'),('pessoa','usuario_id'),('pessoa','nome_completo'),('pessoa','email'),('pessoa','telefone'),
                 ('pessoa','ativo'),('pessoa','deleted_at'),('pessoa','criado_em'),('pessoa','atualizado_em'),
                 ('usuario_perfil','usuario_id'),('usuario_perfil','perfil_id'),('perfil','id'),('perfil','codigo')) AS x(tab, col)
   WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c
                      WHERE c.table_schema = 'core' AND c.table_name = x.tab AND c.column_name = x.col);
  IF faltando IS NOT NULL THEN
    RAISE EXCEPTION 'Pré-checagem falhou: faltam colunas em core: %', faltando;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos_worker') THEN
    RAISE EXCEPTION 'Pré-checagem falhou: papel app_eventos_worker não existe';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'eventos_sync_colaborador_dono'
              AND (rolcanlogin OR rolinherit OR rolbypassrls OR rolsuper OR rolcreaterole OR rolcreatedb)) THEN
    RAISE EXCEPTION 'Pré-checagem falhou: eventos_sync_colaborador_dono já existe com atributos diferentes de NOLOGIN NOINHERIT NOBYPASSRLS';
  END IF;
END $$;

-- 2) Papel dono da função: sem login, não herda nada, não ignora RLS.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'eventos_sync_colaborador_dono') THEN
    BEGIN
      CREATE ROLE eventos_sync_colaborador_dono NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END IF;
END $$;
COMMENT ON ROLE eventos_sync_colaborador_dono IS
  'Dono de eventos.sincronizar_colaborador (C-mínima). Só grants por coluna em core.usuario/pessoa e policies próprias. Nunca LOGIN.';

GRANT USAGE ON SCHEMA core TO eventos_sync_colaborador_dono;

-- 3) Grants por coluna, só o que a função usa (coluna a coluna no relatório). Sem DELETE e sem TRUNCATE.
--    core.usuario: R1 — procura por lower(btrim(email)) e deleted_at, lê ativo/telefone, cria com o e-mail normalizado.
--    NUNCA UPDATE de email.
GRANT SELECT (id, email, telefone, ativo, deleted_at)               ON core.usuario TO eventos_sync_colaborador_dono;
GRANT INSERT (email, telefone, ativo, criado_em, atualizado_em)      ON core.usuario TO eventos_sync_colaborador_dono;
GRANT UPDATE (telefone, ativo, atualizado_em)                        ON core.usuario TO eventos_sync_colaborador_dono;
--    core.pessoa: R2/R3 — lê o vínculo e os campos que compara; usuario_id só é preenchido quando nulo (regra na função).
GRANT SELECT (id, usuario_id, nome_completo, email, telefone, ativo, deleted_at) ON core.pessoa TO eventos_sync_colaborador_dono;
GRANT INSERT (usuario_id, nome_completo, email, telefone, ativo, criado_em, atualizado_em) ON core.pessoa TO eventos_sync_colaborador_dono;
GRANT UPDATE (usuario_id, nome_completo, email, telefone, ativo, atualizado_em) ON core.pessoa TO eventos_sync_colaborador_dono;
--    R4 — perfil do Eventos (EVENTOS_*, qualquer escopo).
GRANT SELECT (usuario_id, perfil_id) ON core.usuario_perfil TO eventos_sync_colaborador_dono;
GRANT SELECT (id, codigo)            ON core.perfil         TO eventos_sync_colaborador_dono;

-- 4) RLS (ligada e não forçada nas quatro, conferido no catálogo em 08/12): policies só para o dono.
--    usuario: só linhas não apagadas.  pessoa: SELECT vê também as apagadas (detecta vínculo ocupado por linha
--    apagada, pessoa_usuario_id_unique vale para todas); escrita só em linha não apagada.
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT * FROM (VALUES
    ('usuario',        'eventos_sync_colaborador_select', 'SELECT', 'USING (deleted_at IS NULL)'),
    ('usuario',        'eventos_sync_colaborador_insert', 'INSERT', 'WITH CHECK (deleted_at IS NULL)'),
    ('usuario',        'eventos_sync_colaborador_update', 'UPDATE', 'USING (deleted_at IS NULL) WITH CHECK (deleted_at IS NULL)'),
    ('pessoa',         'eventos_sync_colaborador_select', 'SELECT', 'USING (true)'),
    ('pessoa',         'eventos_sync_colaborador_insert', 'INSERT', 'WITH CHECK (deleted_at IS NULL)'),
    ('pessoa',         'eventos_sync_colaborador_update', 'UPDATE', 'USING (deleted_at IS NULL) WITH CHECK (deleted_at IS NULL)'),
    ('usuario_perfil', 'eventos_sync_colaborador_select', 'SELECT', 'USING (true)'),
    ('perfil',         'eventos_sync_colaborador_select', 'SELECT', 'USING (true)')
  ) AS v(tabela, nome, comando, expressao)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'core' AND tablename = p.tabela AND policyname = p.nome) THEN
      EXECUTE format('CREATE POLICY %I ON core.%I AS PERMISSIVE FOR %s TO eventos_sync_colaborador_dono %s',
                     p.nome, p.tabela, p.comando, p.expressao);
    END IF;
  END LOOP;
END $$;

-- 5) Defensivo: o worker não escreve direto em core.usuario/core.pessoa (J1). Hoje já não tem; no-op idempotente.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON core.usuario, core.pessoa FROM app_eventos_worker;

COMMIT;
