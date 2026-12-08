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
--    usuario: SELECT só linhas não apagadas; INSERT com o filtro mínimo do P9 (abaixo); UPDATE só em linha não apagada.
--    pessoa: SELECT só pessoas do Eventos ou do login da chamada (J7, 13:16; mais restrito que o USING (true) aceito com
--    condições a–d na "Resposta J7"); INSERT e UPDATE só em linha não apagada.
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT * FROM (VALUES
    ('usuario',        'eventos_sync_colaborador_select', 'SELECT', 'USING (deleted_at IS NULL)'),
    -- P9 (Segurança, re-revisão do #71, "Resposta J7" item 2; gerente 13:50): o INSERT do dono em core.usuario só passa
    -- com o e-mail já normalizado, linha não apagada e sem NENHUMA variante existente (lower(btrim)) — inclusive apagada,
    -- se a linha apagada for visível ao dono (a policy de SELECT dele esconde apagados; nesse caso sobra o
    -- usuario_email_unique, e a função trata como EMAIL_EM_USO_APAGADO). Põe a R1 e o J4 na policy, não só na função.
    ('usuario',        'eventos_sync_colaborador_insert', 'INSERT',
       'WITH CHECK (email = pg_catalog.lower(pg_catalog.btrim(email)) AND deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM core.usuario u WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(pg_catalog.btrim(core.usuario.email))))'),
    ('usuario',        'eventos_sync_colaborador_update', 'UPDATE', 'USING (deleted_at IS NULL) WITH CHECK (deleted_at IS NULL)'),
    -- J7 (Segurança, 13:16): o dono só vê core.pessoa que é do Eventos (tem linha em eventos.pessoa_evento) ou que está
    -- ligada ao login da chamada em curso. O login é informado pela própria função num GUC local da transação
    -- (eventos.sync_usuario_id), escrito só dentro dela. Cobre a linha nova do INSERT ... RETURNING (tem usuario_id) e a
    -- pessoa apagada presa ao login (conflito). Fora da função (SET ROLE de teste), o GUC está vazio: só pessoas do Eventos.
    ('pessoa',         'eventos_sync_colaborador_select', 'SELECT',
       'USING (EXISTS (SELECT 1 FROM eventos.pessoa_evento pe WHERE pe.pessoa_id = pessoa.id) OR (pessoa.usuario_id IS NOT NULL AND pessoa.usuario_id::text = NULLIF(pg_catalog.current_setting(''eventos.sync_usuario_id'', true), '''')))'),
    ('pessoa',         'eventos_sync_colaborador_insert', 'INSERT', 'WITH CHECK (deleted_at IS NULL)'),
    ('pessoa',         'eventos_sync_colaborador_update', 'UPDATE', 'USING (deleted_at IS NULL) WITH CHECK (deleted_at IS NULL)'),
    ('usuario_perfil', 'eventos_sync_colaborador_select', 'SELECT', 'USING (true)'),
    ('perfil',         'eventos_sync_colaborador_select', 'SELECT', 'USING (true)')
  ) AS v(tabela, nome, comando, expressao)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'core' AND tablename = p.tabela AND policyname = p.nome) THEN
      EXECUTE format('CREATE POLICY %I ON core.%I AS PERMISSIVE FOR %s TO eventos_sync_colaborador_dono %s',
                     p.nome, p.tabela, p.comando, p.expressao);
    ELSIF p.tabela = 'usuario' AND p.nome = 'eventos_sync_colaborador_insert' THEN
      -- P9: bancos onde a versão anterior (WITH CHECK (deleted_at IS NULL)) já foi aplicada recebem o filtro mínimo.
      EXECUTE format('ALTER POLICY %I ON core.%I WITH CHECK (email = pg_catalog.lower(pg_catalog.btrim(email)) AND deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM core.usuario u WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) = pg_catalog.lower(pg_catalog.btrim(core.usuario.email))))',
                     p.nome, p.tabela);
    ELSIF p.tabela = 'pessoa' AND p.nome = 'eventos_sync_colaborador_select' THEN
      -- J7: bancos onde a versão anterior (USING (true)) já foi aplicada recebem a policy restrita.
      EXECUTE format('ALTER POLICY %I ON core.%I USING (EXISTS (SELECT 1 FROM eventos.pessoa_evento pe WHERE pe.pessoa_id = pessoa.id) OR (pessoa.usuario_id IS NOT NULL AND pessoa.usuario_id::text = NULLIF(pg_catalog.current_setting(''eventos.sync_usuario_id'', true), '''')))',
                     p.nome, p.tabela);
    END IF;
  END LOOP;
END $$;

-- 4b) P9 (Segurança, re-revisão do #71, "Resposta J7" item 3; gerente 13:50): limite de mudanças de core.usuario.ativo
--     feitas pelo dono da sincronização, valendo também FORA da função (UPDATE direto como o dono, por SET ROLE de quem
--     tiver SET). A policy de UPDATE fica em deleted_at IS NULL (o parecer diz que filtro por linha mais estreito não
--     funciona: a R4 reativa logins sem pessoa_evento). O limite é por janela móvel de 1 hora e conta só DESATIVAÇÕES
--     (ativo -> inativo) feitas como o dono: 50 por hora, o mesmo número e o mesmo sentido da trava de desativações da
--     função (achado 3). Reativação não conta: a R4 já bloqueia reativar quem tem perfil, e contar reativação faria o
--     limite do banco cortar antes o da função (testado: 1 reativação + 49 desativações = 50, a 50ª recusada).
--     Acima disso: 54000 e a instrução inteira desfaz.
--     Como se sabe que a escrita foi "como o dono": um gatilho SECURITY INVOKER por instrução grava o txid da transação
--     numa marca quando current_user = eventos_sync_colaborador_dono (dentro da função SECURITY DEFINER e num SET ROLE
--     direto). O gatilho de contagem é SECURITY DEFINER de um papel próprio (eventos_sync_limite_dono) e lê as tabelas de
--     transição; só conta se a transação estiver marcada. A marca fica num schema fechado. O dono da sincronização só
--     consegue INSERIR a marca da própria transação (forjar a marca só faz a escrita dele ser contada); não lê nem apaga
--     marca nem contagem. Um GUC não serviria: quem escreve pode fazer set_config antes. A ordem dos dois gatilhos é
--     alfabética pelo nome: eventos_sync_limite_a_marca < eventos_sync_limite_b_conta.
--     postgres (dono das tabelas) não é contado nem limitado.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'eventos_sync_limite_dono') THEN
    BEGIN
      CREATE ROLE eventos_sync_limite_dono NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END IF;
END $$;
COMMENT ON ROLE eventos_sync_limite_dono IS
  'P9: dono do schema eventos_sync_limite (marca de transação e contagem de mudanças de core.usuario.ativo feitas como eventos_sync_colaborador_dono). Nunca LOGIN.';
GRANT eventos_sync_limite_dono TO CURRENT_USER;   -- só para o ALTER ... OWNER abaixo; devolvido no fim

CREATE SCHEMA IF NOT EXISTS eventos_sync_limite AUTHORIZATION eventos_sync_limite_dono;
REVOKE ALL ON SCHEMA eventos_sync_limite FROM PUBLIC;

CREATE TABLE IF NOT EXISTS eventos_sync_limite.marca_tx (
  txid bigint PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS eventos_sync_limite.mudanca_ativo (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quando     timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  novo_ativo boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS mudanca_ativo_quando_idx ON eventos_sync_limite.mudanca_ativo (quando);
ALTER TABLE eventos_sync_limite.marca_tx      OWNER TO eventos_sync_limite_dono;
ALTER TABLE eventos_sync_limite.mudanca_ativo OWNER TO eventos_sync_limite_dono;
ALTER TABLE eventos_sync_limite.marca_tx      ENABLE ROW LEVEL SECURITY;
ALTER TABLE eventos_sync_limite.mudanca_ativo ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'eventos_sync_limite' AND tablename = 'marca_tx') THEN
    CREATE POLICY eventos_sync_limite_dono_tudo ON eventos_sync_limite.marca_tx TO eventos_sync_limite_dono USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'eventos_sync_limite' AND tablename = 'mudanca_ativo') THEN
    CREATE POLICY eventos_sync_limite_dono_tudo ON eventos_sync_limite.mudanca_ativo TO eventos_sync_limite_dono USING (true) WITH CHECK (true);
  END IF;
END $$;
REVOKE ALL ON eventos_sync_limite.marca_tx, eventos_sync_limite.mudanca_ativo FROM PUBLIC;

-- Marca: SECURITY INVOKER, para enxergar o current_user de quem fez o UPDATE (num gatilho SECURITY DEFINER,
-- current_user é o dono da função do gatilho; testado). Para gravar a marca, o dono da sincronização recebe só
-- USAGE no schema fechado e INSERT em marca_tx, com policy que só aceita o txid da própria transação; sem SELECT,
-- UPDATE nem DELETE ali.
CREATE OR REPLACE FUNCTION eventos_sync_limite.marcar_escrita_do_dono()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
AS $m$
BEGIN
  IF current_user = 'eventos_sync_colaborador_dono' THEN
    INSERT INTO eventos_sync_limite.marca_tx (txid) VALUES (pg_catalog.txid_current()) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NULL;
END
$m$;
ALTER FUNCTION eventos_sync_limite.marcar_escrita_do_dono() OWNER TO eventos_sync_limite_dono;
GRANT USAGE ON SCHEMA eventos_sync_limite TO eventos_sync_colaborador_dono;
GRANT INSERT ON eventos_sync_limite.marca_tx TO eventos_sync_colaborador_dono;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'eventos_sync_limite' AND tablename = 'marca_tx'
                  AND policyname = 'eventos_sync_colaborador_dono_marca') THEN
    CREATE POLICY eventos_sync_colaborador_dono_marca ON eventos_sync_limite.marca_tx
      FOR INSERT TO eventos_sync_colaborador_dono WITH CHECK (txid = pg_catalog.txid_current());
  END IF;
END $$;

-- Contagem (DEFINER do papel do limite), com tabelas de transição OLD/NEW.
CREATE OR REPLACE FUNCTION eventos_sync_limite.contar_mudanca_ativo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $c$
DECLARE
  v_n     integer;
  v_antes integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM eventos_sync_limite.marca_tx WHERE txid = pg_catalog.txid_current()) THEN
    RETURN NULL;   -- escrita que não foi como o dono (postgres, GH): não conta
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('eventos_sync_limite.mudanca_ativo', 0));
  SELECT count(*) INTO v_n
    FROM novas n JOIN antigas a ON a.id OPERATOR(pg_catalog.=) n.id
   WHERE a.ativo AND NOT n.ativo;   -- só desativação (ativo -> inativo)
  IF v_n > 0 THEN
    DELETE FROM eventos_sync_limite.mudanca_ativo WHERE quando < pg_catalog.clock_timestamp() - interval '2 hours';
    -- marcas de transações já encerradas (a transação atual sempre tem a própria linha em pg_locks)
    DELETE FROM eventos_sync_limite.marca_tx m
     WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_locks l
                        WHERE l.locktype = 'transactionid' AND l.transactionid::text = m.txid::text);
    SELECT count(*) INTO v_antes
      FROM eventos_sync_limite.mudanca_ativo
     WHERE quando > pg_catalog.clock_timestamp() - interval '1 hour';
    IF v_antes + v_n > 50 THEN
      RAISE EXCEPTION 'P9: limite de 50 mudanças de core.usuario.ativo por hora pelo dono da sincronização (janela de 1 h: %, esta instrução: %)',
        v_antes, v_n USING ERRCODE = '54000';
    END IF;
    INSERT INTO eventos_sync_limite.mudanca_ativo (novo_ativo)
    SELECT n.ativo FROM novas n JOIN antigas a ON a.id OPERATOR(pg_catalog.=) n.id
     WHERE a.ativo AND NOT n.ativo;   -- só desativação (ativo -> inativo)
  END IF;
  RETURN NULL;
END
$c$;
ALTER FUNCTION eventos_sync_limite.contar_mudanca_ativo() OWNER TO eventos_sync_limite_dono;
REVOKE ALL ON FUNCTION eventos_sync_limite.marcar_escrita_do_dono(), eventos_sync_limite.contar_mudanca_ativo() FROM PUBLIC;

-- Gatilhos em core.usuario (tabela do GH). Só UPDATE: INSERT de login novo não muda ativo de ninguém.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = 'core.usuario'::regclass AND tgname = 'eventos_sync_limite_a_marca') THEN
    CREATE TRIGGER eventos_sync_limite_a_marca AFTER UPDATE ON core.usuario
      FOR EACH STATEMENT EXECUTE FUNCTION eventos_sync_limite.marcar_escrita_do_dono();
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = 'core.usuario'::regclass AND tgname = 'eventos_sync_limite_b_conta') THEN
    CREATE TRIGGER eventos_sync_limite_b_conta AFTER UPDATE ON core.usuario
      REFERENCING OLD TABLE AS antigas NEW TABLE AS novas
      FOR EACH STATEMENT EXECUTE FUNCTION eventos_sync_limite.contar_mudanca_ativo();
  END IF;
END $$;
REVOKE eventos_sync_limite_dono FROM CURRENT_USER;

-- 5) Defensivo: o worker não escreve direto em core.usuario/core.pessoa (J1). Hoje já não tem; no-op idempotente.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON core.usuario, core.pessoa FROM app_eventos_worker;

COMMIT;
