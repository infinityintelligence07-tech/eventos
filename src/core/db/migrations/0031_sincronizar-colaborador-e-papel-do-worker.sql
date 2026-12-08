-- 0031 (EXPAND): o worker deixa de depender do papel postgres.
--   A) eventos.sincronizar_colaborador (C-mínima, parecer J1 da Segurança): a sincronização de colaboradores escreve em
--      core.usuario/core.pessoa SÓ por esta função SECURITY DEFINER, cujo dono é eventos_sync_colaborador_dono (NOLOGIN,
--      NOINHERIT, sem BYPASSRLS). Os grants e policies dele em core são do GH (gh-proposta-worker-core.sql, aplicada ANTES);
--      aqui ficam os de eventos.*. O worker só recebe EXECUTE.
--   B) pgboss_eventos (opção (a) do runbook v3.2): posse do schema e de todos os objetos passa ao app_eventos_worker
--      (o pg-boss roda migrate no start e precisa ser dono para DDL). O postgres continua alcançando tudo pela
--      participação no papel (GRANT ... WITH INHERIT TRUE, SET TRUE), que mantém o rollback da 2W até a Fase 6
--      (fase6-revoke-postgres-worker.sql devolve a participação a admin/sem inherit/sem set).
--   C) Grants de eventos.* dos jobs do worker: conferidos no ensaio (todos os jobs como app_eventos_worker, 0 x 42501).
-- Roda como postgres (MIGRATION_DATABASE_URL), numa transação do migrator. Idempotente.
-- GDT-14 (Segurança, 13:16) e gerente 13:19, nesta versão:
--   função: SET lock_timeout = '5s' e SET statement_timeout = '15s' (achados 1 e 6); R4 bloqueia reativação para QUALQUER
--   perfil em core.usuario_perfil (achado 2, decisão do gerente); whitelist de funções = códigos de colaborador.ts:21-30
--   do PR #72 (achado 3); trava de 50 desativações por hora (achado 3); EMAIL_EM_USO_APAGADO em vez de 23505 (achado 8);
--   correlation_id do job via GUC local eventos.correlation_id (UUID validado), sem mudar a assinatura; policy de INSERT
--   do worker na trilha sem entidade PESSOA (achado 7); marcador [[0031-participacao: ...]] antes do GRANT B.1 (achado 5).
-- ORDEM DE TRAVAS da função: trava consultiva do e-mail normalizado -> core.usuario -> core.pessoa ->
--   eventos.pessoa_evento (a mesma do Meu cadastro, core.editar_meu_contato: pessoa antes de pessoa_evento). Quem chamar a
--   função DEPOIS de travar pessoa_evento (ex.: travarStaff) pode gerar deadlock 40P01 (achado 1, teste do Dev no PR #72).
-- Rollback: 0031_sincronizar-colaborador-e-papel-do-worker.down.sql. Locks: ALTER OWNER pega AccessExclusive por
-- objeto de pgboss_eventos (milissegundos cada); lock_timeout 5s: se o worker segurar uma tabela, tudo desfaz.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
SET LOCAL statement_timeout = '60s';--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos_worker') THEN
    RAISE EXCEPTION '0031: papel app_eventos_worker não existe (0009)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'eventos' AND table_name = 'pessoa_evento'
                  AND column_name = 'nome_completo_editado_em') THEN
    RAISE EXCEPTION '0031: faltam as marcas da 0030';
  END IF;
  -- Fora da produção (bancos de teste sem a proposta do GH) o papel nasce aqui, com os mesmos atributos.
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'eventos_sync_colaborador_dono') THEN
    BEGIN
      CREATE ROLE eventos_sync_colaborador_dono NOLOGIN NOINHERIT NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;
    EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL;
    END;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'eventos_sync_colaborador_dono'
              AND (rolcanlogin OR rolinherit OR rolbypassrls OR rolsuper OR rolcreaterole OR rolcreatedb)) THEN
    RAISE EXCEPTION '0031: eventos_sync_colaborador_dono precisa ser NOLOGIN NOINHERIT NOBYPASSRLS';
  END IF;
END $$;
--> statement-breakpoint
-- A.1) O que o dono usa em eventos.* (por coluna; sem DELETE/TRUNCATE).
GRANT USAGE ON SCHEMA eventos TO eventos_sync_colaborador_dono;--> statement-breakpoint
GRANT SELECT (pessoa_id, iam_control_user_id, nome_completo_editado_em, email_editado_em, telefone_editado_em) ON eventos.pessoa_evento TO eventos_sync_colaborador_dono;--> statement-breakpoint
GRANT INSERT (pessoa_id, iam_control_user_id, criado_em, atualizado_em) ON eventos.pessoa_evento TO eventos_sync_colaborador_dono;--> statement-breakpoint
GRANT UPDATE (iam_control_user_id, atualizado_em) ON eventos.pessoa_evento TO eventos_sync_colaborador_dono;--> statement-breakpoint
GRANT INSERT (pessoa_id, funcao_id) ON eventos.pessoa_funcao TO eventos_sync_colaborador_dono;--> statement-breakpoint
GRANT SELECT (id, codigo, ativo, cargo_do_evento) ON eventos.funcao TO eventos_sync_colaborador_dono;--> statement-breakpoint
GRANT INSERT (entidade, entidade_id, acao, origem, dados) ON eventos.registro_acao TO eventos_sync_colaborador_dono;--> statement-breakpoint
-- Trava de volume (GDT-14, achado 3): o dono lê só as colunas da contagem de desativações da última hora, e só as linhas
-- SISTEMA/PESSOA (policy eventos_sync_colaborador_select abaixo). Sem UPDATE/DELETE.
GRANT SELECT (entidade, acao, origem, dados, criado_em) ON eventos.registro_acao TO eventos_sync_colaborador_dono;--> statement-breakpoint
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT * FROM (VALUES
    -- Leitura de todas as linhas de pessoa_evento: a função precisa ver o staff de outro iam/sem iam para acusar
    -- CONFLITO_DE_VINCULO (R2). Só 5 colunas, e o dono não tem login (só a função o usa).
    ('pessoa_evento', 'eventos_sync_colaborador_select', 'SELECT', 'USING (true)'),
    -- Escrita (BAIXO da Segurança, 08/12): só linha que fica ligada a um colaborador do IAM Control; nunca apaga o vínculo.
    ('pessoa_evento', 'eventos_sync_colaborador_insert', 'INSERT', 'WITH CHECK (iam_control_user_id IS NOT NULL)'),
    ('pessoa_evento', 'eventos_sync_colaborador_update', 'UPDATE', 'USING (true) WITH CHECK (iam_control_user_id IS NOT NULL)'),
    ('pessoa_funcao', 'eventos_sync_colaborador_insert', 'INSERT',
       'WITH CHECK (EXISTS (SELECT 1 FROM eventos.pessoa_evento pe WHERE pe.pessoa_id = pessoa_funcao.pessoa_id AND pe.iam_control_user_id IS NOT NULL))'),
    ('funcao',        'eventos_sync_colaborador_select', 'SELECT', 'USING (true)'),
    -- Trilha (R5): só inclusão de SISTEMA sobre PESSOA. "Sem autor humano" já vem do check registro_acao_autoria
    -- (SISTEMA => usuario_id e acesso_sdc_id nulos); a policy não cita essas colunas para não prender o .down da 0016.
    ('registro_acao', 'eventos_sync_colaborador_insert', 'INSERT',
       'WITH CHECK (origem = ''SISTEMA'' AND entidade = ''PESSOA'')'),
    ('registro_acao', 'eventos_sync_colaborador_select', 'SELECT',
       'USING (origem = ''SISTEMA'' AND entidade = ''PESSOA'')')
  ) AS v(tabela, nome, comando, expressao)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'eventos' AND tablename = p.tabela AND policyname = p.nome) THEN
      EXECUTE format('CREATE POLICY %I ON eventos.%I AS PERMISSIVE FOR %s TO eventos_sync_colaborador_dono %s', p.nome, p.tabela, p.comando, p.expressao);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
-- A.2) Quem roda a migration passa a agir como o dono SÓ dentro desta transação: CREATE OR REPLACE e GRANT/REVOKE de
-- EXECUTE exigem ser (ou herdar) o dono, e ALTER OWNER exige SET ROLE para ele e CREATE dele no schema. Tudo retirado em A.5.
DO $$
BEGIN
  GRANT eventos_sync_colaborador_dono TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
  GRANT CREATE ON SCHEMA eventos TO eventos_sync_colaborador_dono;
END $$;
--> statement-breakpoint
-- A.3) A função. Assinatura fechada em 08/12 (assinatura-sincronizar-colaborador.sql). Sem SQL dinâmico; todo nome
-- qualificado; search_path fixo. Ordem de travas igual à do Meu cadastro (core.editar_meu_contato trava core.pessoa e
-- depois eventos.pessoa_evento; o travarStaff vem depois dela): advisory do e-mail -> core.usuario -> core.pessoa ->
-- eventos.pessoa_evento. O salvar não trava core.usuario, então não há ciclo.
CREATE OR REPLACE FUNCTION eventos.sincronizar_colaborador(
  p_iam_control_user_id bigint,
  p_email               text,
  p_nome                text,
  p_telefone            text,
  p_ativo               boolean,
  p_escalavel           boolean,
  p_funcoes             text[])
RETURNS TABLE (resultado text, usuario_id uuid, pessoa_id uuid, campos text[])
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '15s'
AS $fn$
DECLARE
  v_email    text := pg_catalog.lower(pg_catalog.btrim(p_email));
  v_nome     text := pg_catalog.regexp_replace(pg_catalog.btrim(p_nome), '\s+', ' ', 'g');
  v_tel      text := NULLIF(pg_catalog.btrim(p_telefone), '');
  v_agora    timestamptz := pg_catalog.now();
  v_res      text;
  v_campos   text[] := ARRAY[]::text[];
  v_conflito boolean := false;
  v_n        integer;
  v_u_id     uuid;
  v_u_ativo  boolean;
  v_u_tel    text;
  v_u_criado boolean := false;
  v_desativou boolean := false;
  v_tem_pe   boolean := false;
  v_por_iam  boolean := false;
  v_pe_iam   bigint;
  v_m_nc     timestamptz;
  v_m_em     timestamptz;
  v_m_tel    timestamptz;
  v_p_id     uuid;
  v_p_usuario uuid;
  v_p_nc     text;
  v_p_em     text;
  v_p_tel    text;
  v_p_ativo  boolean;
  v_novo_nc  text;
  v_novo_em  text;
  v_novo_tel text;
  v_corr     text;
  v_desat_h  integer;
BEGIN
  -- Correlation id do job (GDT-14, auditoria): lido do GUC local da transação eventos.correlation_id, que o job define com
  -- set_config('eventos.correlation_id', <job.id>, true). A assinatura NÃO muda. Só entra na trilha se for um UUID válido;
  -- qualquer outro valor é ignorado (não vai para a trilha e não gera erro).
  v_corr := pg_catalog.current_setting('eventos.correlation_id', true);
  IF v_corr IS NULL OR v_corr OPERATOR(pg_catalog.!~) '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    v_corr := NULL;
  ELSE
    v_corr := pg_catalog.lower(v_corr);
  END IF;

  -- Parâmetros (mensagens sem o valor recebido: LGPD).
  IF p_iam_control_user_id IS NULL OR p_iam_control_user_id <= 0 THEN
    RAISE EXCEPTION 'iam_control_user_id inválido' USING ERRCODE = '22023';
  END IF;
  IF v_email IS NULL OR pg_catalog.length(v_email) > 254
     OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'e-mail fora do formato' USING ERRCODE = '22023';
  END IF;
  IF v_nome IS NULL OR v_nome = '' OR pg_catalog.length(v_nome) > 200 THEN
    RAISE EXCEPTION 'nome vazio ou longo demais' USING ERRCODE = '22023';
  END IF;
  IF v_tel IS NOT NULL AND pg_catalog.length(v_tel) > 40 THEN
    RAISE EXCEPTION 'telefone longo demais' USING ERRCODE = '22023';
  END IF;
  -- Whitelist de funções (GDT-14, achado 3): só os códigos de eventos.funcao que o mapeamento do job produz
  -- (colaborador.ts:21-30 do PR #72, igual em e7921b4 e no head 545b55d). Qualquer outro código aborta a chamada.
  IF p_funcoes IS NOT NULL AND EXISTS (
       SELECT 1 FROM pg_catalog.unnest(p_funcoes) AS f(codigo)
        WHERE f.codigo IS NULL
           OR f.codigo OPERATOR(pg_catalog.<>) ALL (ARRAY['STAFF','DJ','FOTOGRAFO','SOCIAL_MEDIA','LIDER_EVENTO','LIDER','PALESTRANTE']::text[])) THEN
    RAISE EXCEPTION 'função fora da lista permitida para a sincronização' USING ERRCODE = '22023';
  END IF;
  IF p_ativo IS NULL OR p_escalavel IS NULL THEN
    RAISE EXCEPTION 'ativo e escalavel são obrigatórios' USING ERRCODE = '22023';
  END IF;

  -- 1) Trava consultiva do e-mail normalizado: chave de 64 bits com namespace próprio (não colide com 130013 de
  --    trava-do-tipo.ts, que usa a forma de duas chaves, nem com eventos.comprovante_custo:*).
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('eventos.sincronizar_colaborador:' OPERATOR(pg_catalog.||) v_email, 0));

  -- 2) Login pelo e-mail normalizado (R1). Nunca se altera core.usuario.email.
  SELECT u.id, u.ativo, u.telefone INTO v_u_id, v_u_ativo, v_u_tel
    FROM core.usuario u
   WHERE pg_catalog.lower(pg_catalog.btrim(u.email)) OPERATOR(pg_catalog.=) v_email
     AND u.deleted_at IS NULL
   ORDER BY u.id
   LIMIT 1
     FOR UPDATE;

  -- J7: a policy de SELECT do dono em core.pessoa só mostra pessoas do Eventos (com pessoa_evento) ou ligadas ao login
  -- desta chamada. O login é informado à policy por um GUC local da transação, escrito só aqui (a função é a dona).
  PERFORM pg_catalog.set_config('eventos.sync_usuario_id', COALESCE(v_u_id::text, ''), true);

  IF v_u_id IS NULL AND NOT p_ativo THEN
    RETURN QUERY SELECT 'IGNORADO_INATIVO'::text, NULL::uuid, NULL::uuid, ARRAY[]::text[];
    RETURN;
  END IF;

  -- 3) Qual pessoa (leitura sem trava): o staff pelo iam_control_user_id; senão, a pessoa viva do login.
  SELECT pe.pessoa_id INTO v_p_id FROM eventos.pessoa_evento pe
   WHERE pe.iam_control_user_id OPERATOR(pg_catalog.=) p_iam_control_user_id;
  v_por_iam := FOUND;
  IF NOT v_por_iam AND v_u_id IS NOT NULL THEN
    SELECT p.id INTO v_p_id FROM core.pessoa p
     WHERE p.usuario_id OPERATOR(pg_catalog.=) v_u_id AND p.deleted_at IS NULL;
  END IF;

  -- Login sem pessoa viva, mas preso a uma pessoa apagada (pessoa_usuario_id_unique vale para todas): criar outra
  -- violaria o unique; é conflito (R2), não erro.
  IF v_p_id IS NULL AND v_u_id IS NOT NULL AND p_ativo AND p_escalavel AND EXISTS (
        SELECT 1 FROM core.pessoa o WHERE o.usuario_id OPERATOR(pg_catalog.=) v_u_id) THEN
    v_conflito := true;
  END IF;

  -- 4) Travas na ordem do Meu cadastro (core.editar_meu_contato, M7/M11): core.pessoa e depois eventos.pessoa_evento.
  --    Com as linhas travadas, tudo é conferido de novo (pode ter mudado durante a espera).
  IF v_p_id IS NOT NULL AND NOT v_conflito THEN
    SELECT p.usuario_id, p.nome_completo, p.email, p.telefone, p.ativo
      INTO v_p_usuario, v_p_nc, v_p_em, v_p_tel, v_p_ativo
      FROM core.pessoa p
     WHERE p.id OPERATOR(pg_catalog.=) v_p_id AND p.deleted_at IS NULL
       FOR UPDATE;
    IF NOT FOUND THEN
      v_conflito := true;                                   -- o staff aponta para uma pessoa apagada
    ELSE
      SELECT pe.iam_control_user_id, pe.nome_completo_editado_em, pe.email_editado_em, pe.telefone_editado_em
        INTO v_pe_iam, v_m_nc, v_m_em, v_m_tel
        FROM eventos.pessoa_evento pe
       WHERE pe.pessoa_id OPERATOR(pg_catalog.=) v_p_id
         FOR UPDATE;
      v_tem_pe := FOUND;
      IF v_por_iam AND (NOT v_tem_pe OR v_pe_iam IS DISTINCT FROM p_iam_control_user_id) THEN
        v_conflito := true;                                 -- o vínculo do staff mudou durante a espera
      ELSIF v_tem_pe AND v_pe_iam IS NOT NULL AND v_pe_iam OPERATOR(pg_catalog.<>) p_iam_control_user_id THEN
        v_conflito := true;                                 -- o login já é de outro colaborador do IAM Control (R2)
      ELSIF v_p_usuario IS NOT NULL AND v_p_usuario IS DISTINCT FROM v_u_id THEN
        v_conflito := true;                                 -- a pessoa já é de outro login (ataque J1)
      ELSIF v_p_usuario IS NULL AND v_u_id IS NOT NULL AND EXISTS (
              SELECT 1 FROM core.pessoa o
               WHERE o.usuario_id OPERATOR(pg_catalog.=) v_u_id AND o.id OPERATOR(pg_catalog.<>) v_p_id) THEN
        v_conflito := true;                                 -- o login já é de outra pessoa
      END IF;
    END IF;
  END IF;

  IF v_conflito THEN
    -- Exceção decidida pelo gerente (12:27): o lado seguro é tirar o acesso. Só a desativação, nada mais.
    IF NOT p_ativo AND v_u_id IS NOT NULL AND v_u_ativo THEN
      -- Trava de volume (GDT-14, achado 3): no máximo 50 desativações de login por hora (janela móvel), contadas na
      -- trilha SINCRONIZACAO_DESATIVADO e nas de conflito com desativação. Trava consultiva global para serializar a
      -- contagem entre chamadas simultâneas (sempre depois da trava do e-mail: sem ciclo). Passou do limite: 54000 e
      -- a transação da chamada desfaz.
      PERFORM pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('eventos.sincronizar_colaborador:volume-desativacao', 0));
      SELECT pg_catalog.count(*) INTO v_desat_h
        FROM eventos.registro_acao r
       WHERE r.entidade OPERATOR(pg_catalog.=) 'PESSOA'
         AND r.criado_em OPERATOR(pg_catalog.>) pg_catalog.now() - interval '1 hour'
         AND r.origem OPERATOR(pg_catalog.=) 'SISTEMA'
         AND (r.acao OPERATOR(pg_catalog.=) 'SINCRONIZACAO_DESATIVADO'
              OR (r.acao OPERATOR(pg_catalog.=) 'SINCRONIZACAO_CONFLITO_DE_VINCULO'
                  AND r.dados OPERATOR(pg_catalog.->) 'campos' OPERATOR(pg_catalog.@>) '["usuario.ativo"]'::jsonb));
      IF v_desat_h OPERATOR(pg_catalog.>=) 50 THEN
        RAISE EXCEPTION 'limite de 50 desativações por hora atingido; nada foi desativado nesta chamada'
          USING ERRCODE = '54000';
      END IF;
      UPDATE core.usuario u SET ativo = false, atualizado_em = v_agora WHERE u.id OPERATOR(pg_catalog.=) v_u_id;
      v_campos := ARRAY['usuario.ativo']::text[];
    END IF;
    INSERT INTO eventos.registro_acao (entidade, entidade_id, acao, origem, dados)
    VALUES ('PESSOA', COALESCE(v_p_id, v_u_id), 'SINCRONIZACAO_CONFLITO_DE_VINCULO', 'SISTEMA',
            pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('funcao', 'eventos.sincronizar_colaborador',
                                          'alvo', CASE WHEN v_p_id IS NULL THEN 'usuario' ELSE 'pessoa' END,
                                          'usuario_id', v_u_id, 'campos', pg_catalog.to_jsonb(v_campos),
                                          'session_user', pg_catalog.session_user()::text,
                                          'correlation_id', v_corr)));
    RETURN QUERY SELECT 'CONFLITO_DE_VINCULO'::text, v_u_id, v_p_id, v_campos;
    RETURN;
  END IF;

  -- 5) R4 (decisão do gerente, 13:19, GDT-14 achado 2): não reativa quem tem QUALQUER perfil em core.usuario_perfil
  --    (do Eventos ou do GH), em qualquer escopo. Reativar passa a ser ação manual. Só a trilha.
  IF v_u_id IS NOT NULL AND NOT v_u_ativo AND p_ativo AND EXISTS (
        SELECT 1 FROM core.usuario_perfil up
         WHERE up.usuario_id OPERATOR(pg_catalog.=) v_u_id) THEN
    INSERT INTO eventos.registro_acao (entidade, entidade_id, acao, origem, dados)
    VALUES ('PESSOA', COALESCE(v_p_id, v_u_id), 'SINCRONIZACAO_REATIVACAO_BLOQUEADA', 'SISTEMA',
            pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('funcao', 'eventos.sincronizar_colaborador',
                                          'alvo', CASE WHEN v_p_id IS NULL THEN 'usuario' ELSE 'pessoa' END,
                                          'usuario_id', v_u_id, 'campos', '[]'::jsonb,
                                          'session_user', pg_catalog.session_user()::text,
                                          'correlation_id', v_corr)));
    RETURN QUERY SELECT 'REATIVACAO_BLOQUEADA'::text, v_u_id, v_p_id, ARRAY[]::text[];
    RETURN;
  END IF;

  -- 6) Login: cria só com o e-mail normalizado (R1) ou atualiza telefone/ativo.
  IF v_u_id IS NULL THEN
    BEGIN
      INSERT INTO core.usuario (email, telefone, ativo, criado_em, atualizado_em)
      VALUES (v_email, v_tel, true, v_agora, v_agora)
      RETURNING id INTO v_u_id;
    EXCEPTION WHEN unique_violation OR insufficient_privilege THEN
      -- GDT-14, achado 8: existe um usuário APAGADO com o mesmo e-mail cru (usuario_email_unique vale para apagados), e a
      -- busca acima só vê não apagados. Sem religar: resultado tratado + trilha, em vez de 23505 repetido a cada ciclo.
      -- P9 (13:50): a policy de INSERT do dono em core.usuario (gh-proposta-worker-core.sql) recusa com 42501 (violação de
      -- RLS) o e-mail que tem variante (lower(btrim)) em outra linha, se essa linha for visível ao dono. A busca do passo 2
      -- já achou os não apagados; sobra a variante de um APAGADO. Nesse INSERT, 42501 só pode vir dessa policy (o dono tem
      -- INSERT nas colunas da lista): mesmo tratamento do achado 8, EMAIL_EM_USO_APAGADO com trilha, em vez de erro repetido.
      INSERT INTO eventos.registro_acao (entidade, entidade_id, acao, origem, dados)
      VALUES ('PESSOA', '00000000-0000-0000-0000-000000000000'::uuid, 'SINCRONIZACAO_EMAIL_EM_USO_APAGADO', 'SISTEMA',
              pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('funcao', 'eventos.sincronizar_colaborador',
                                            'alvo', 'nenhum', 'iam_control_user_id', p_iam_control_user_id,
                                            'campos', '[]'::jsonb, 'session_user', pg_catalog.session_user()::text,
                                            'correlation_id', v_corr)));
    END;
    IF v_u_id IS NULL THEN
      RETURN QUERY SELECT 'EMAIL_EM_USO_APAGADO'::text, NULL::uuid, NULL::uuid, ARRAY[]::text[];
      RETURN;
    END IF;
    PERFORM pg_catalog.set_config('eventos.sync_usuario_id', v_u_id::text, true);
    v_u_criado := true;
    v_campos := v_campos OPERATOR(pg_catalog.||) ARRAY['usuario.email', 'usuario.ativo']::text[];
    IF v_tel IS NOT NULL THEN v_campos := v_campos OPERATOR(pg_catalog.||) 'usuario.telefone'::text; END IF;
  ELSE
    IF v_tel IS NOT NULL AND v_tel IS DISTINCT FROM v_u_tel THEN
      UPDATE core.usuario u SET telefone = v_tel, atualizado_em = v_agora WHERE u.id OPERATOR(pg_catalog.=) v_u_id;
      v_campos := v_campos OPERATOR(pg_catalog.||) 'usuario.telefone'::text;
    END IF;
    IF v_u_ativo AND NOT p_ativo THEN
    -- Trava de volume (GDT-14, achado 3): no máximo 50 desativações de login por hora (janela móvel), contadas na
    -- trilha SINCRONIZACAO_DESATIVADO e nas de conflito com desativação. Trava consultiva global para serializar a
    -- contagem entre chamadas simultâneas (sempre depois da trava do e-mail: sem ciclo). Passou do limite: 54000 e
    -- a transação da chamada desfaz.
    PERFORM pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('eventos.sincronizar_colaborador:volume-desativacao', 0));
    SELECT pg_catalog.count(*) INTO v_desat_h
      FROM eventos.registro_acao r
     WHERE r.entidade OPERATOR(pg_catalog.=) 'PESSOA'
       AND r.criado_em OPERATOR(pg_catalog.>) pg_catalog.now() - interval '1 hour'
       AND r.origem OPERATOR(pg_catalog.=) 'SISTEMA'
       AND (r.acao OPERATOR(pg_catalog.=) 'SINCRONIZACAO_DESATIVADO'
            OR (r.acao OPERATOR(pg_catalog.=) 'SINCRONIZACAO_CONFLITO_DE_VINCULO'
                AND r.dados OPERATOR(pg_catalog.->) 'campos' OPERATOR(pg_catalog.@>) '["usuario.ativo"]'::jsonb));
    IF v_desat_h OPERATOR(pg_catalog.>=) 50 THEN
      RAISE EXCEPTION 'limite de 50 desativações por hora atingido; nada foi desativado nesta chamada'
        USING ERRCODE = '54000';
    END IF;
      UPDATE core.usuario u SET ativo = false, atualizado_em = v_agora WHERE u.id OPERATOR(pg_catalog.=) v_u_id;
      v_campos := v_campos OPERATOR(pg_catalog.||) 'usuario.ativo'::text;
      v_desativou := true;
    ELSIF NOT v_u_ativo AND p_ativo THEN
      UPDATE core.usuario u SET ativo = true, atualizado_em = v_agora WHERE u.id OPERATOR(pg_catalog.=) v_u_id;
      v_campos := v_campos OPERATOR(pg_catalog.||) 'usuario.ativo'::text;
    END IF;
  END IF;

  -- 7) Pessoa: cria só para staff ativo e escalável (minimização, igual a hoje); senão atualiza com a regra do 0015 (R3).
  IF v_p_id IS NULL THEN
    IF p_ativo AND p_escalavel THEN
      INSERT INTO core.pessoa (usuario_id, nome_completo, email, telefone, ativo, criado_em, atualizado_em)
      VALUES (v_u_id, v_nome, v_email, v_tel, true, v_agora, v_agora)
      RETURNING id INTO v_p_id;
      v_campos := v_campos OPERATOR(pg_catalog.||) ARRAY['pessoa.usuario_id', 'pessoa.nome_completo', 'pessoa.email', 'pessoa.ativo']::text[];
      IF v_tel IS NOT NULL THEN v_campos := v_campos OPERATOR(pg_catalog.||) 'pessoa.telefone'::text; END IF;
    END IF;
  ELSE
    v_novo_nc  := CASE WHEN v_m_nc  IS NULL THEN v_nome ELSE v_p_nc END;
    v_novo_em  := CASE WHEN v_m_em  IS NULL THEN v_email ELSE v_p_em END;
    v_novo_tel := CASE WHEN v_m_tel IS NULL THEN COALESCE(v_tel, v_p_tel) ELSE v_p_tel END;
    IF v_novo_nc  IS DISTINCT FROM v_p_nc  THEN v_campos := v_campos OPERATOR(pg_catalog.||) 'pessoa.nome_completo'::text; END IF;
    IF v_novo_em  IS DISTINCT FROM v_p_em  THEN v_campos := v_campos OPERATOR(pg_catalog.||) 'pessoa.email'::text; END IF;
    IF v_novo_tel IS DISTINCT FROM v_p_tel THEN v_campos := v_campos OPERATOR(pg_catalog.||) 'pessoa.telefone'::text; END IF;
    IF v_p_usuario IS NULL THEN v_campos := v_campos OPERATOR(pg_catalog.||) 'pessoa.usuario_id'::text; END IF;
    IF p_ativo IS DISTINCT FROM v_p_ativo THEN v_campos := v_campos OPERATOR(pg_catalog.||) 'pessoa.ativo'::text; END IF;
    IF v_novo_nc IS DISTINCT FROM v_p_nc OR v_novo_em IS DISTINCT FROM v_p_em OR v_novo_tel IS DISTINCT FROM v_p_tel
       OR v_p_usuario IS NULL OR p_ativo IS DISTINCT FROM v_p_ativo THEN
      -- As marcas são relidas na mesma instrução (LEFT JOIN), como pede o 0015; com pessoa_evento travada, batem
      -- com as lidas acima.
      UPDATE core.pessoa p
         SET nome_completo = CASE WHEN pe.nome_completo_editado_em IS NULL THEN v_nome ELSE p.nome_completo END,
             email         = CASE WHEN pe.email_editado_em IS NULL THEN v_email ELSE p.email END,
             telefone      = CASE WHEN pe.telefone_editado_em IS NULL THEN COALESCE(v_tel, p.telefone) ELSE p.telefone END,
             usuario_id    = COALESCE(p.usuario_id, v_u_id),
             ativo         = p_ativo,
             atualizado_em = v_agora
        FROM (SELECT v_p_id AS id) alvo
        LEFT JOIN eventos.pessoa_evento pe ON pe.pessoa_id OPERATOR(pg_catalog.=) alvo.id
       WHERE p.id OPERATOR(pg_catalog.=) alvo.id;
    END IF;
  END IF;

  -- 8) Staff escalável: pessoa_evento com o iam_control_user_id (só preenche vínculo nulo) e as funções (só acrescenta).
  IF p_escalavel AND v_p_id IS NOT NULL THEN
    IF NOT v_tem_pe THEN
      INSERT INTO eventos.pessoa_evento (pessoa_id, iam_control_user_id, criado_em, atualizado_em)
      VALUES (v_p_id, p_iam_control_user_id, v_agora, v_agora);
      v_campos := v_campos OPERATOR(pg_catalog.||) 'pessoa_evento.iam_control_user_id'::text;
    ELSIF v_pe_iam IS NULL THEN
      UPDATE eventos.pessoa_evento pe SET iam_control_user_id = p_iam_control_user_id, atualizado_em = v_agora
       WHERE pe.pessoa_id OPERATOR(pg_catalog.=) v_p_id;
      v_campos := v_campos OPERATOR(pg_catalog.||) 'pessoa_evento.iam_control_user_id'::text;
    END IF;
    IF p_funcoes IS NOT NULL AND pg_catalog.cardinality(p_funcoes) > 0 THEN
      INSERT INTO eventos.pessoa_funcao (pessoa_id, funcao_id)
      SELECT v_p_id, f.id FROM eventos.funcao f
       WHERE f.ativo AND NOT f.cargo_do_evento AND f.codigo OPERATOR(pg_catalog.=) ANY (p_funcoes)
      ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n > 0 THEN v_campos := v_campos OPERATOR(pg_catalog.||) 'pessoa_funcao'::text; END IF;
    END IF;
  END IF;

  v_res := CASE WHEN v_u_criado THEN 'CRIADO'
                WHEN v_desativou THEN 'DESATIVADO'
                WHEN pg_catalog.cardinality(v_campos) > 0 THEN 'ATUALIZADO'
                ELSE 'SEM_MUDANCA' END;

  -- 9) Trilha só de inclusão (R5), na mesma transação: nomes dos campos e session_user, nunca valores.
  IF v_res OPERATOR(pg_catalog.<>) 'SEM_MUDANCA' THEN
    INSERT INTO eventos.registro_acao (entidade, entidade_id, acao, origem, dados)
    VALUES ('PESSOA', COALESCE(v_p_id, v_u_id), 'SINCRONIZACAO_' OPERATOR(pg_catalog.||) v_res, 'SISTEMA',
            pg_catalog.jsonb_strip_nulls(pg_catalog.jsonb_build_object('funcao', 'eventos.sincronizar_colaborador',
                                          'alvo', CASE WHEN v_p_id IS NULL THEN 'usuario' ELSE 'pessoa' END,
                                          'usuario_id', v_u_id, 'campos', pg_catalog.to_jsonb(v_campos),
                                          'session_user', pg_catalog.session_user()::text,
                                          'correlation_id', v_corr)));
  END IF;

  RETURN QUERY SELECT v_res, v_u_id, v_p_id, v_campos;
END
$fn$;
--> statement-breakpoint
COMMENT ON FUNCTION eventos.sincronizar_colaborador(bigint, text, text, text, boolean, boolean, text[]) IS
  'Sincronização de um colaborador do IAM Control (C-mínima). Regras R1-R5 fixas: nunca altera core.usuario.email, nunca religa vínculo, respeita *_editado_em, não reativa perfil EVENTOS_*, grava trilha sem valores. EXECUTE só app_eventos_worker.';
--> statement-breakpoint
-- A.4) EXECUTE só para o worker (feito como dono, por isso antes da troca de posse).
REVOKE ALL ON FUNCTION eventos.sincronizar_colaborador(bigint, text, text, text, boolean, boolean, text[]) FROM PUBLIC;--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','app_eventos','app_eventos_leitura','app_eventos_copia'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION eventos.sincronizar_colaborador(bigint, text, text, text, boolean, boolean, text[]) FROM %I', r);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION eventos.sincronizar_colaborador(bigint, text, text, text, boolean, boolean, text[]) TO app_eventos_worker;--> statement-breakpoint
-- A.4b) Achado 9 (GDT-14; Dev no #72, 13:41): relatório de logins ativos cujo e-mail não está mais na lista de ativos do
-- IAM Control (offboarding quando o e-mail muda no IAM). Só LEITURA: devolve SOMENTE ids (uuid); não desativa nada.
-- Dono: o mesmo eventos_sync_colaborador_dono da sincronização. Já tem SELECT (id, email, ativo, deleted_at) em
-- core.usuario e policy de SELECT (deleted_at IS NULL); um papel novo só duplicaria esses grants sem ganho.
-- Array: NULL ou vazio -> 22023 (um array vazio faria "NOT IN ()" devolver TODOS os logins ativos: proibido).
-- Elemento NULL ou em branco no array -> 22023 (lista do IAM incompleta/errada não pode virar relatório).
-- Limite: 5000 e-mails por chamada (22023 acima). Motivo: o job manda a lista inteira de colaboradores ativos do IAM
-- numa chamada; 5000 dá folga de ordem de grandeza sobre o tamanho atual e limita memória/CPU de um worker abusivo.
-- Comparação: lower(btrim()) dos dois lados (R1). Logins apagados e inativos ficam fora.
CREATE OR REPLACE FUNCTION eventos.logins_ativos_fora_do_iam(p_emails text[])
RETURNS TABLE (usuario_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
SET lock_timeout = '5s'
SET statement_timeout = '15s'
AS $lf$
DECLARE
  v_lista text[];
BEGIN
  IF p_emails IS NULL OR pg_catalog.cardinality(p_emails) IS NULL OR pg_catalog.cardinality(p_emails) = 0 THEN
    RAISE EXCEPTION 'lista de e-mails do IAM vazia ou nula' USING ERRCODE = '22023';
  END IF;
  IF pg_catalog.cardinality(p_emails) > 5000 THEN
    RAISE EXCEPTION 'lista de e-mails do IAM acima do limite de 5000' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.unnest(p_emails) AS e(email)
              WHERE e.email IS NULL OR pg_catalog.btrim(e.email) OPERATOR(pg_catalog.=) '') THEN
    RAISE EXCEPTION 'lista de e-mails do IAM com item nulo ou em branco' USING ERRCODE = '22023';
  END IF;
  SELECT pg_catalog.array_agg(DISTINCT pg_catalog.lower(pg_catalog.btrim(e.email))) INTO v_lista
    FROM pg_catalog.unnest(p_emails) AS e(email);
  RETURN QUERY
    SELECT u.id
      FROM core.usuario u
     WHERE u.ativo
       AND u.deleted_at IS NULL
       AND pg_catalog.lower(pg_catalog.btrim(u.email)) OPERATOR(pg_catalog.<>) ALL (v_lista)
     ORDER BY u.id;
END
$lf$;
--> statement-breakpoint
COMMENT ON FUNCTION eventos.logins_ativos_fora_do_iam(text[]) IS
  'Achado 9 (GDT-14): ids (uuid) de logins ativos e não apagados cujo lower(btrim(email)) não está na lista de e-mails ativos do IAM Control. Só leitura, não desativa. NULL/vazio/item em branco/>5000 = 22023. EXECUTE só app_eventos_worker.';
--> statement-breakpoint
REVOKE ALL ON FUNCTION eventos.logins_ativos_fora_do_iam(text[]) FROM PUBLIC;--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role','app_eventos','app_eventos_leitura','app_eventos_copia'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION eventos.logins_ativos_fora_do_iam(text[]) FROM %I', r);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION eventos.logins_ativos_fora_do_iam(text[]) TO app_eventos_worker;--> statement-breakpoint
-- A.5) Dono = eventos_sync_colaborador_dono (a ACL acima acompanha a troca) e fim da participação temporária.
DO $$
BEGIN
  IF (SELECT p.proowner FROM pg_catalog.pg_proc p
       WHERE p.oid = 'eventos.sincronizar_colaborador(bigint,text,text,text,boolean,boolean,text[])'::regprocedure)
     <> 'eventos_sync_colaborador_dono'::regrole THEN
    ALTER FUNCTION eventos.sincronizar_colaborador(bigint, text, text, text, boolean, boolean, text[]) OWNER TO eventos_sync_colaborador_dono;
  END IF;
  IF (SELECT p.proowner FROM pg_catalog.pg_proc p
       WHERE p.oid = 'eventos.logins_ativos_fora_do_iam(text[])'::regprocedure)
     <> 'eventos_sync_colaborador_dono'::regrole THEN
    ALTER FUNCTION eventos.logins_ativos_fora_do_iam(text[]) OWNER TO eventos_sync_colaborador_dono;
  END IF;
  REVOKE CREATE ON SCHEMA eventos FROM eventos_sync_colaborador_dono;
  REVOKE eventos_sync_colaborador_dono FROM CURRENT_USER;
END $$;
--> statement-breakpoint
-- Achado 7 (GDT-14): a trilha SINCRONIZACAO_* só pode nascer da função. O worker (e o app) inseriam direto em
-- eventos.registro_acao linhas com entidade PESSOA e origem SISTEMA (policy WITH CHECK (true)). Restringe a policy de
-- INSERT do worker: entidade <> 'PESSOA'. Os jobs do worker gravam EVENTO/VAGA (sincronizar-turmas, vagas). O app_eventos
-- continua como está: o Meu cadastro ainda grava PESSOA pelo app (parecer: mesma restrição quando esse caminho for pela
-- função do GH). Rollback: 0031.down devolve WITH CHECK (true).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'eventos' AND tablename = 'registro_acao'
              AND policyname = 'app_eventos_worker_historico_insert') THEN
    ALTER POLICY app_eventos_worker_historico_insert ON eventos.registro_acao WITH CHECK (entidade <> 'PESSOA');
  END IF;
END $$;
--> statement-breakpoint
-- B) pgboss_eventos, opção (a). A 0031 é a ÚNICA dona do GRANT da participação postgres -> worker e do seu marcador
--    (GDT-14, achado 5 / C3; gerente 13:19). A seção A da fase0-grants-proposta só confere.
-- B.0) Marcador do estado ANTERIOR da participação (linha de grantor postgres) no COMMENT ON ROLE app_eventos_worker:
--    [[0031-participacao: antes=ausente]] ou [[0031-participacao: antes=presente;admin=..;inherit=..;set=..]].
--    Convive com [[fase6-participacao: ...]] no mesmo comentário: cada script só acrescenta/remove o seu marcador.
--    Só grava se ainda não houver o seu marcador (reaplicar não sobrescreve).
DO $$
DECLARE v_atual text; v_linha text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') AND current_user <> 'app_eventos_worker' THEN
    SELECT pg_catalog.shobj_description(r.oid, 'pg_authid') INTO v_atual FROM pg_catalog.pg_roles r WHERE r.rolname = 'app_eventos_worker';
    IF v_atual IS NULL OR pg_catalog.strpos(v_atual, '[[0031-participacao:') = 0 THEN
      SELECT CASE WHEN count(*) = 0 THEN 'antes=ausente'
                  ELSE 'antes=presente;admin=' || bool_and(m.admin_option)::text || ';inherit=' || bool_and(m.inherit_option)::text
                       || ';set=' || bool_and(m.set_option)::text END
        INTO v_linha
        FROM pg_catalog.pg_auth_members m
       WHERE m.roleid = 'app_eventos_worker'::regrole AND m.member = 'postgres'::regrole AND m.grantor = 'postgres'::regrole;
      EXECUTE format('COMMENT ON ROLE app_eventos_worker IS %L',
                     CASE WHEN v_atual IS NULL OR v_atual = '' THEN '' ELSE v_atual || ' ' END || '[[0031-participacao: ' || v_linha || ']]');
    END IF;
  END IF;
END $$;
--> statement-breakpoint
-- B.1) postgres passa a herdar o worker (e pode SET ROLE para ele): exigido pelo ALTER OWNER e pelo rollback da 2W.
--      Hoje (08/12, pg_auth_members): app_eventos_worker -> postgres admin=true inherit=false set=false (grantor
--      supabase_admin). Este GRANT cria uma segunda linha, grantor = postgres. A Fase 6 revoga só ela.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') AND current_user <> 'app_eventos_worker' THEN
    GRANT app_eventos_worker TO postgres WITH INHERIT TRUE, SET TRUE;
  END IF;
END $$;
--> statement-breakpoint
-- B.2) Posse. ALTER SCHEMA OWNER exige que o novo dono tenha CREATE no banco: concedido e retirado nesta transação.
--      Depois, cada objeto (tabelas e partições, sequências soltas, funções, tipos). Índices, sequências de coluna e
--      tipos de linha acompanham a tabela. Sem o schema (banco de teste sem pg-boss), não faz nada.
DO $$
DECLARE o record;
BEGIN
  IF to_regnamespace('pgboss_eventos') IS NULL THEN
    RAISE NOTICE '0031: pgboss_eventos não existe aqui; posse não transferida';
    RETURN;
  END IF;
  IF (SELECT n.nspowner FROM pg_catalog.pg_namespace n WHERE n.nspname = 'pgboss_eventos')
     IS DISTINCT FROM 'app_eventos_worker'::regrole THEN
    EXECUTE format('GRANT CREATE ON DATABASE %I TO app_eventos_worker', current_database());
    ALTER SCHEMA pgboss_eventos OWNER TO app_eventos_worker;
    EXECUTE format('REVOKE CREATE ON DATABASE %I FROM app_eventos_worker', current_database());
  END IF;
  FOR o IN SELECT c.oid::regclass AS nome, c.relkind FROM pg_catalog.pg_class c
            WHERE c.relnamespace = 'pgboss_eventos'::regnamespace AND c.relkind IN ('r','p','v','m','f','S')
              AND c.relowner <> 'app_eventos_worker'::regrole
              -- sequência de coluna (serial/identity) acompanha a tabela; partições NÃO (ALTER TABLE não desce nelas)
                              AND NOT (c.relkind = 'S' AND EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_class'::regclass
                                AND d.objid = c.oid AND d.refobjsubid > 0 AND d.deptype IN ('a','i')))
  LOOP
    EXECUTE format(CASE o.relkind WHEN 'S' THEN 'ALTER SEQUENCE %s OWNER TO app_eventos_worker'
                                  WHEN 'v' THEN 'ALTER VIEW %s OWNER TO app_eventos_worker'
                                  WHEN 'm' THEN 'ALTER MATERIALIZED VIEW %s OWNER TO app_eventos_worker'
                                  WHEN 'f' THEN 'ALTER FOREIGN TABLE %s OWNER TO app_eventos_worker'
                                  ELSE 'ALTER TABLE %s OWNER TO app_eventos_worker' END, o.nome);
  END LOOP;
  FOR o IN SELECT p.oid::regprocedure AS nome, p.prokind FROM pg_catalog.pg_proc p
            WHERE p.pronamespace = 'pgboss_eventos'::regnamespace AND p.proowner <> 'app_eventos_worker'::regrole
  LOOP
    EXECUTE format(CASE o.prokind WHEN 'p' THEN 'ALTER PROCEDURE %s OWNER TO app_eventos_worker'
                                  WHEN 'a' THEN 'ALTER AGGREGATE %s OWNER TO app_eventos_worker'
                                  ELSE 'ALTER FUNCTION %s OWNER TO app_eventos_worker' END, o.nome);
  END LOOP;
  FOR o IN SELECT t.oid::regtype AS nome FROM pg_catalog.pg_type t
            WHERE t.typnamespace = 'pgboss_eventos'::regnamespace AND t.typowner <> 'app_eventos_worker'::regrole
              AND (t.typtype IN ('e','d','r','m') OR (t.typtype = 'c' AND (SELECT c.relkind FROM pg_catalog.pg_class c WHERE c.oid = t.typrelid) = 'c'))
  LOOP
    EXECUTE format('ALTER TYPE %s OWNER TO app_eventos_worker', o.nome);
  END LOOP;
  -- Objetos que o pg-boss criar rodando como postgres (rollback da 2W com upgrade do pacote) já nascem acessíveis ao
  -- worker. A posse deles volta ao worker com pgboss-normalizar-dono.sql (o mesmo laço acima).
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'postgres') THEN
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA pgboss_eventos GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLES TO app_eventos_worker;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA pgboss_eventos GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO app_eventos_worker;
    ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA pgboss_eventos GRANT EXECUTE ON FUNCTIONS TO app_eventos_worker;
  END IF;
END $$;
