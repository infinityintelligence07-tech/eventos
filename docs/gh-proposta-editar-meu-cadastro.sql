-- =====================================================================================
-- docs/gh-proposta-editar-meu-cadastro.sql
-- PROPOSTA do Arquiteto (ADR 0015), ainda SEM revisão do Dados (dono do SQL) e da Segurança de produção.
-- Revisada após o parecer da Segurança de 08/12/2026 (M1 a M14, sem Crítico nem Alto) e após as respostas do Gerente
--   de Projetos de 08/12/2026 (12:44 UTC-3): dono dedicado da função é CONDIÇÃO (E10).
-- Função no iam-pessoas (banco do GH) para o Meu cadastro do Eventos: o staff edita o PRÓPRIO contato
-- (nome_completo, nome_social, email de contato, telefone) em core.pessoa. Não mexe em core.usuario (login).
-- NÃO é migration do Eventos e não roda no deploy.
-- CONDIÇÕES PARA APLICAR NO iam-pessoas (todas PENDENTES), nesta ordem:
--   1) V9 (seção VERIFICAR, ANTES de aplicar): web e worker do Eventos conectados como app_eventos*, nenhum como postgres;
--   2) revisão do responsável pelo GH (regra 3 do ADR 0001), que confirma se core.pessoa.email é usado para login,
--      recuperação de senha ou notificação (se for, o e-mail de contato deixa de ser editável);
--   3) OK explícito do usuário. Via apply_migration do conector Supabase (nome sugerido eventos_editar_meu_contato,
--      arquivo -aplicar-conector extraído pelo Dados), seguida da seção VERIFICAR e do registro de aplicação (quem, quando, sha256).
--   Logo depois de aplicar, rode o VERIFICAR. Se o V1c/V1d acusar set=true numa membership do dono dedicado, rode
--   REVOKE gh_dono_editar_meu_contato FROM <papel> GRANTED BY <papel> como o mesmo papel e rode o VERIFICAR de novo.
--   Registre quem aplicou, quando e o sha256 do arquivo aplicado (pergunta 1 do parecer v2 da Segurança).
-- Testes: SÓ em banco descartável local (porta configurável, ex.: 55499), seed sintético. NUNCA na 55432 do usuário
--   nem em banco remoto. Roteiro: /workspace/briefings/editar-meu-cadastro-testes-local.sh.
-- =====================================================================================

-- ======================== APLICAR ========================
-- Consumo (referência para o Dev), dentro de transacao() (papel app_eventos), em comandos SEPARADOS:
--   1º  (o que já existe) set local statement_timeout = '15s'            -- _base/banco.ts; NÃO leva o set_config
--   2º  SÓ quando o grupo B mudou, no módulo único do C1 (ADR 0014; PR #70):
--         SELECT pg_catalog.set_config('app.usuario_id', $1, true);       -- helper definirUsuarioDaSessao(tx, UsuarioIdDaSessao)
--   3º  SELECT resultado, campos, alvo_pessoa_id, alvo_usuario_id FROM core.editar_meu_contato($alterar, ...novos, ...antes);
--   $1 = core.usuario.id resolvido a partir da sessão (staffDaIdentidade), tipado UsuarioIdDaSessao. is_local=true.
--   Nunca no mesmo statement do set_config (a ordem de avaliação não é garantida) e nunca dentro de transacao() em si.
-- ORDEM DOS LOCKS (M7/M11 do parecer): core.usuario -> core.pessoa -> eventos.pessoa_evento, em todo caminho.
--   O salvar chama ESTA função ANTES do travarStaff (pessoa_evento FOR UPDATE); a função já trava core.pessoa e depois
--   a linha de pessoa_evento, nessa ordem. A sync (eventos.sincronizar_colaborador, ADR 0016) segue a mesma ordem.
--   Quem travar pessoa_evento antes de core.pessoa pode dar 40P01 com a sync. O app trata 40P01 e 40001 como "tente de novo".
-- Semântica:
--   - p_alterar: só os campos que o staff mudou (PATCH). Os outros não são tocados.
--   - p_antes_*: o valor CRU que a tela leu do banco (sem trim, sem caixa, sem normalização). Divergiu => 'CONFLITO' e
--     nada é gravado (o app devolve 409). A resposta CONFLITO nunca traz o valor atual.
--   - Identidade ausente/inválida, pessoa/usuário inativo ou sem pessoa_evento => 'SEM_PESSOA' (falha fechada).
--   - A função devolve alvo_pessoa_id e alvo_usuario_id: o app grava registro_acao.entidade_id com o que a função devolveu
--     e falha se divergir da pessoa esperada (a trilha amarra o alvo real).
--   - Nome completo vazio, só com espaços/invisíveis ou sem letra é recusado (22023); nome social vazio vira NULL;
--     e-mail e telefone vazios viram NULL. O app grava nome_completo_editado_em (e as demais marcas) para os campos devolvidos.
--   - Telefone chega normalizado pelo app em E.164: BR sem DDI recebe +55; estrangeiro só é aceito se já vier em
--     E.164 válido com "+". Aqui só se confere o formato geral (sem exigir 55); estrangeiro válido não é recusado.
--     Exterior (decisão do Gerente de Projetos, 08/12/2026): o valor gravado fica "+" e os dígitos; o app tira só espaços,
--     hífens e parênteses. A função não normaliza separadores do telefone: recusa se o app mandar com eles.
--   - Mensagens de erro nunca trazem o valor recebido (LGPD; nada de dado pessoal em log).
-- LIMITE ASSUMIDO (M6): A identidade vem de um GUC (app.usuario_id) que o chamador grava e que pode ser forjado: a função protege contra escrita acidental em outra pessoa, não contra código malicioso nem injeção de SQL com o papel app_eventos.
-- DONO DEDICADO (condição E10 do ADR 0015; igual em tipo ao do ADR 0016, Decisão 2): a função é de um papel próprio,
--   gh_dono_editar_meu_contato (nome provisório, do Dados): NOLOGIN, NOINHERIT, sem SUPERUSER, sem BYPASSRLS, sem CREATEDB/CREATEROLE.
--   Ele recebe só o necessário: USAGE nos schemas core e eventos; SELECT por coluna no que lê; UPDATE por coluna no que
--   grava (4 colunas de contato e atualizado_em de core.pessoa); UPDATE (pessoa_id) em eventos.pessoa_evento só porque
--   o SELECT ... FOR UPDATE exige UPDATE; e uma policy para ele (TO gh_dono_editar_meu_contato) por comando usado em cada uma das 3 tabelas.
--   Não é o dono de core.pessoa nem de eventos.pessoa_evento e não é membro de nenhum papel de app. Um papel por função:
--   NÃO é o papel do dono de eventos.sincronizar_colaborador (0016), que precisa de INSERT/UPDATE em core.usuario e de trilha.
--   Atributos proibidos do papel (SUPERUSER, BYPASSRLS, LOGIN, herança) e membership fazem a pré-checagem abortar.
-- QUEM APLICA (achado do Dados, 08/12/2026; P2 do parecer da Segurança sobre o PR #71): assuma que quem aplica NÃO é superusuário
--   (no Supabase o postgres não é superusuário). Regras deste arquivo:
--   - Todos os atributos do papel dedicado são fixados no CREATE ROLE (NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB
--     NOCREATEROLE NOREPLICATION). Se o papel já existe, o ALTER ROLE reafirma só NOLOGIN NOINHERIT: um não superusuário não pode
--     alterar SUPERUSER, e não pode alterar BYPASSRLS/CREATEDB/REPLICATION sem ter o próprio atributo. Os demais atributos são
--     conferidos pela pré-checagem e pelo V1c.
--   - PG16+: quem cria um papel com CREATEROLE recebe automaticamente ADMIN OPTION sobre ele (concedida pelo bootstrap superuser), com
--     SET FALSE e INHERIT FALSE. Essa membership administrativa do criador é ESPERADA: a pré-checagem e o V1c a aceitam. Ela permite
--     conceder ou revogar membership do papel e (com a opção SET) trocar o dono; não herda privilégios nem permite SET ROLE.
--   - Para a função nascer do dono dedicado, o passo 2b concede a quem aplica a opção SET (temporária), os passos 3 a 5 rodam com
--     SET ROLE no dono, e o passo 6 REVOGA a opção SET. No fim, a única membership do dono é a ADMIN do criador, com inherit=false e set=false.
--   - O dono dedicado ganha CREATE nos schemas core e eventos só durante esta transação (o PG exige CREATE no schema para criar a função);
--     é revogado no passo 6.
--   Pré-requisito de quem aplica: CREATEROLE, dono dos schemas core e eventos (ou CREATE neles) e dono das 3 tabelas (policies).
-- ACOPLAMENTO (M10): esta é a primeira função do core que lê um objeto do Eventos (eventos.pessoa_evento). plpgsql liga
--   tarde: renomear essa tabela quebra em tempo de execução (42P01). Teste de contrato no Eventos: a função existe e roda
--   com um seed. A função entra na baseline do GH-System com esse acoplamento declarado.
-- Desfazer: gh-proposta-editar-meu-cadastro.down.sql. Locks ao aplicar: catálogo (pg_proc); nenhum lock de tabela.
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
  -- Dono dedicado (E10): se o papel já existe, ele precisa ser o papel certo. Se não existe, o passo 2 o cria.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'gh_dono_editar_meu_contato'
             AND (rolsuper OR rolbypassrls OR rolcanlogin OR rolinherit OR rolcreatedb OR rolcreaterole OR rolreplication)) THEN
    RAISE EXCEPTION 'Pré-checagem falhou: o papel gh_dono_editar_meu_contato existe com atributo proibido (precisa ser NOLOGIN, NOINHERIT, sem SUPERUSER, sem BYPASSRLS)';
  END IF;
  -- Membership do dono dedicado (P2): no PG16+, quando um não superusuário com CREATEROLE cria um papel, o bootstrap superuser concede
  --   sozinho "GRANT dono TO criador WITH ADMIN TRUE, SET FALSE, INHERIT FALSE". Essa membership administrativa do criador é ESPERADA e não
  --   conta: ela só permite conceder ou revogar membership do papel; não herda privilégios nem permite SET ROLE (set=false).
  --   Aborta: o dono membro de outro papel; outro papel membro do dono; e qualquer membership com inherit_option = true (inclusive a de
  --   quem aplica). Uma membership com set_option = true de quem aplica é tolerada aqui só porque o passo 6 a revoga se foi este arquivo
  --   que a concedeu; o V1c exige set=false e inherit=false no fim.
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m
               JOIN pg_catalog.pg_roles dono   ON dono.oid = m.roleid
               JOIN pg_catalog.pg_roles membro ON membro.oid = m.member
              WHERE (dono.rolname = 'gh_dono_editar_meu_contato' OR membro.rolname = 'gh_dono_editar_meu_contato')
                AND NOT (dono.rolname = 'gh_dono_editar_meu_contato' AND membro.rolname = current_user AND NOT m.inherit_option)) THEN
    RAISE EXCEPTION 'Pré-checagem falhou: o papel gh_dono_editar_meu_contato participa de membership inesperada (deve ser isolado)';
  END IF;
  -- A validação de nome usa [[:alpha:]]: o locale do banco precisa classificar letras Unicode.
  IF NOT (E'\u00e9' ~ '[[:alpha:]]' AND E'\u674e' ~ '[[:alpha:]]') THEN
    RAISE EXCEPTION 'Pré-checagem falhou: o locale do banco não classifica letras Unicode em [[:alpha:]]';
  END IF;
END $$;

-- 2) Dono dedicado da função (E10). Criação idempotente pelo CREATE ROLE com todos os atributos.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'gh_dono_editar_meu_contato') THEN
    CREATE ROLE gh_dono_editar_meu_contato NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END $$;
-- Reafirma só NOLOGIN NOINHERIT (P2). Os outros atributos (NOSUPERUSER, NOBYPASSRLS, NOCREATEDB, NOCREATEROLE, NOREPLICATION) NÃO entram
-- aqui: um não superusuário não pode alterá-los. Eles vêm do CREATE ROLE e são conferidos pela pré-checagem (acima) e pelo V1c.
-- Só quando quem aplica pode alterar o papel (superusuário, ou CREATEROLE com ADMIN OPTION sobre ele); senão o papel já foi conferido
-- pela pré-checagem e nada é alterado.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND rolsuper)
     OR pg_catalog.pg_has_role(current_user, 'gh_dono_editar_meu_contato', 'MEMBER WITH ADMIN OPTION') THEN
    EXECUTE 'ALTER ROLE gh_dono_editar_meu_contato NOLOGIN NOINHERIT';
  END IF;
END $$;

-- 2b) Quem aplica passa a poder SET ROLE no dono dedicado, SÓ DURANTE ESTA TRANSAÇÃO (o passo 6 revoga a opção SET).
--   Só quem tem ADMIN OPTION sobre o dono consegue conceder a opção SET. Superusuário não precisa.
--   Se o papel dedicado foi criado por OUTRO papel e quem aplica não tem ADMIN OPTION, aborta com mensagem clara (nada é alterado).
SELECT pg_catalog.set_config('gh.set_concedido_0015', 'false', true);   -- marca só desta transação: o passo 2b concedeu a opção SET?
DO $$
BEGIN
  IF NOT pg_catalog.pg_has_role(current_user, 'gh_dono_editar_meu_contato', 'SET') THEN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = current_user AND rolsuper)
       OR pg_catalog.pg_has_role(current_user, 'gh_dono_editar_meu_contato', 'MEMBER WITH ADMIN OPTION') THEN
      EXECUTE 'GRANT gh_dono_editar_meu_contato TO CURRENT_USER WITH SET TRUE, INHERIT FALSE';
      PERFORM pg_catalog.set_config('gh.set_concedido_0015', 'true', true);
    ELSE
      RAISE EXCEPTION 'Pré-condição falhou: % não tem ADMIN OPTION sobre gh_dono_editar_meu_contato (papel criado por outro papel); peça a um superusuário: GRANT gh_dono_editar_meu_contato TO % WITH SET TRUE, INHERIT FALSE', current_user, current_user;
    END IF;
  END IF;
END $$;
-- CREATE nos schemas só durante esta transação: o PG exige CREATE no schema para criar a função e trocar o dono dela.
GRANT CREATE ON SCHEMA core, eventos TO gh_dono_editar_meu_contato;

GRANT USAGE ON SCHEMA core, eventos TO gh_dono_editar_meu_contato;
-- Leitura: colunas usadas pela identidade e pela comparação valor a valor.
GRANT SELECT (id, usuario_id, nome_completo, nome_social, email, telefone, ativo, deleted_at) ON core.pessoa TO gh_dono_editar_meu_contato;
GRANT SELECT (id, ativo, deleted_at) ON core.usuario TO gh_dono_editar_meu_contato;
-- Escrita: só as 4 colunas de contato e atualizado_em.
GRANT UPDATE (nome_completo, nome_social, email, telefone, atualizado_em) ON core.pessoa TO gh_dono_editar_meu_contato;
-- pessoa_evento: só a trava (SELECT ... FOR UPDATE exige UPDATE na coluna). O dono NÃO grava marcas.
GRANT SELECT (pessoa_id), UPDATE (pessoa_id) ON eventos.pessoa_evento TO gh_dono_editar_meu_contato;

-- Policies do dono, só para ele (TO gh_dono_editar_meu_contato) e só nos comandos usados. USING/WITH CHECK (true): o recorte "só a própria
-- linha" é feito pela função (WHERE u.id = v_usuario), não pela RLS. Sem policy => a função cai em SEM_PESSOA (falha fechada).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='core' AND tablename='pessoa' AND policyname='editar_meu_contato_dono_select') THEN
    CREATE POLICY editar_meu_contato_dono_select ON core.pessoa FOR SELECT TO gh_dono_editar_meu_contato USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='core' AND tablename='pessoa' AND policyname='editar_meu_contato_dono_update') THEN
    CREATE POLICY editar_meu_contato_dono_update ON core.pessoa FOR UPDATE TO gh_dono_editar_meu_contato USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='core' AND tablename='usuario' AND policyname='editar_meu_contato_dono_select') THEN
    CREATE POLICY editar_meu_contato_dono_select ON core.usuario FOR SELECT TO gh_dono_editar_meu_contato USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='eventos' AND tablename='pessoa_evento' AND policyname='editar_meu_contato_dono_select') THEN
    CREATE POLICY editar_meu_contato_dono_select ON eventos.pessoa_evento FOR SELECT TO gh_dono_editar_meu_contato USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='eventos' AND tablename='pessoa_evento' AND policyname='editar_meu_contato_dono_lock') THEN
    CREATE POLICY editar_meu_contato_dono_lock ON eventos.pessoa_evento FOR UPDATE TO gh_dono_editar_meu_contato USING (true) WITH CHECK (true);
  END IF;
END $$;

-- 3) Função: altera só a pessoa ligada a app.usuario_id (setting de transação gravado pelo app).
-- Criada JÁ como o dono dedicado (SET ROLE): assim não é preciso ALTER FUNCTION ... OWNER TO, e reaplicar (CREATE OR REPLACE)
-- funciona para quem aplica sem ser superusuário. Os passos 3 a 5 rodam como gh_dono_editar_meu_contato.
SET LOCAL ROLE gh_dono_editar_meu_contato;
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
RETURNS TABLE (resultado text, campos text[], alvo_pessoa_id uuid, alvo_usuario_id uuid)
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
  v_trava   uuid;
BEGIN
  IF v_bruto IS NULL
     OR v_bruto !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN QUERY SELECT 'SEM_PESSOA'::text, ARRAY[]::text[], NULL::uuid, NULL::uuid;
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
     FOR UPDATE OF p;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'SEM_PESSOA'::text, ARRAY[]::text[], NULL::uuid, NULL::uuid;
    RETURN;
  END IF;
  -- Ordem de locks (M7/M11): core.pessoa (acima) ANTES de eventos.pessoa_evento, como a sync. Sem pessoa_evento = não é staff.
  SELECT pe.pessoa_id INTO v_trava FROM eventos.pessoa_evento pe WHERE pe.pessoa_id = v_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'SEM_PESSOA'::text, ARRAY[]::text[], NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  -- Concorrência otimista por valor (compare-and-set), só nos campos enviados.
  IF ('nome_completo' = ANY (p_alterar) AND v_nc  IS DISTINCT FROM p_antes_nome_completo)
  OR ('nome_social'   = ANY (p_alterar) AND v_ns  IS DISTINCT FROM p_antes_nome_social)
  OR ('email'         = ANY (p_alterar) AND v_em  IS DISTINCT FROM p_antes_email)
  OR ('telefone'      = ANY (p_alterar) AND v_tel IS DISTINCT FROM p_antes_telefone) THEN
    RETURN QUERY SELECT 'CONFLITO'::text, ARRAY[]::text[], NULL::uuid, NULL::uuid;
    RETURN;
  END IF;

  -- Normalização de defesa (o app já normalizou; aqui garante a regra mesmo se o app falhar).
  n_nc  := pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_nome_completo, '')), '\s+', ' ', 'g');
  n_ns  := NULLIF(pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_nome_social, '')), '\s+', ' ', 'g'), '');
  n_em  := NULLIF(pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, ''))), '');
  n_tel := NULLIF(pg_catalog.btrim(coalesce(p_telefone, '')), '');

  -- Nome (M2/M8, P1): sem controle, sem invisível/bidi (U+0080-009F, U+00AD, U+034F, U+115F, U+1160, U+180E, U+200B-200F, U+2028-202E,
  -- U+2060-2064, U+2066-2069, U+3164, U+FEFF, U+FFA0, U+FFF9-FFFB), com ao menos uma letra
  -- (NBSP e U+3000 não são letra, então "em branco" cai aqui), até 200 caracteres e 800 bytes.
  IF 'nome_completo' = ANY (p_alterar)
     AND (n_nc = '' OR pg_catalog.length(n_nc) > 200 OR pg_catalog.octet_length(n_nc) > 800
          OR n_nc ~ '[[:cntrl:]]' OR n_nc ~ '[\u0080-\u009F\u00AD\u034F\u115F\u1160\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]'
          OR n_nc !~ '[[:alpha:]]') THEN
    RAISE EXCEPTION 'nome completo inválido' USING ERRCODE = '22023';
  END IF;
  IF 'nome_social' = ANY (p_alterar) AND n_ns IS NOT NULL
     AND (pg_catalog.length(n_ns) > 200 OR pg_catalog.octet_length(n_ns) > 800
          OR n_ns ~ '[[:cntrl:]]' OR n_ns ~ '[\u0080-\u009F\u00AD\u034F\u115F\u1160\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]'
          OR n_ns !~ '[[:alpha:]]') THEN
    RAISE EXCEPTION 'nome social inválido' USING ERRCODE = '22023';
  END IF;
  -- E-mail de contato (M8): ASCII, sem ".." nem ponto no fim da parte local, sem começar por = + - @ (fórmula em planilha), TLD alfabético.
  IF 'email' = ANY (p_alterar) AND n_em IS NOT NULL
     AND (pg_catalog.length(n_em) > 254
          OR n_em ~ '\.\.'
          OR n_em !~ '^[a-z0-9]([a-z0-9._%+-]*[a-z0-9_%+-])?@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$') THEN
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
    RETURN QUERY SELECT 'OK'::text, v_campos, v_id, v_usuario;
    RETURN;
  END IF;

  UPDATE core.pessoa p
     SET nome_completo = CASE WHEN 'nome_completo' = ANY (v_campos) THEN n_nc  ELSE p.nome_completo END,
         nome_social   = CASE WHEN 'nome_social'   = ANY (v_campos) THEN n_ns  ELSE p.nome_social   END,
         email         = CASE WHEN 'email'         = ANY (v_campos) THEN n_em  ELSE p.email         END,
         telefone      = CASE WHEN 'telefone'      = ANY (v_campos) THEN n_tel ELSE p.telefone      END,
         atualizado_em = pg_catalog.now()
   WHERE p.id = v_id;

  RETURN QUERY SELECT 'OK'::text, v_campos, v_id, v_usuario;
END
$$;

COMMENT ON FUNCTION core.editar_meu_contato(text[], text, text, text, text, text, text, text, text) IS
  'Meu cadastro do Eventos: o staff altera o próprio contato (nome completo, nome social, e-mail de contato, telefone) na pessoa do usuário em app.usuario_id. Não toca core.usuario. A identidade vem de um GUC (app.usuario_id) que o chamador grava e que pode ser forjado: a função protege contra escrita acidental em outra pessoa, não contra código malicioso nem injeção de SQL com o papel app_eventos. ADR 0015.';

-- 4) (removido) ALTER FUNCTION ... OWNER TO: desnecessário, porque a função já nasce do dono dedicado (passo 3).

-- 5) Grant mínimo: EXECUTE só para o papel de escrita do Eventos. Supabase concede EXECUTE por default privileges: revogar.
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

-- 6) Volta a quem aplica e tira do dono dedicado o CREATE nos schemas (concedido só durante esta transação, passo 2b).
--    O USAGE continua (a função precisa dele para ler e gravar).
RESET ROLE;
REVOKE CREATE ON SCHEMA core, eventos FROM gh_dono_editar_meu_contato;
-- Revoga a opção SET que o passo 2b concedeu (só se foi este arquivo que concedeu). Fica só a membership ADMIN do criador.
DO $$
BEGIN
  IF pg_catalog.current_setting('gh.set_concedido_0015', true) = 'true' THEN
    EXECUTE 'REVOKE gh_dono_editar_meu_contato FROM CURRENT_USER GRANTED BY CURRENT_USER';   -- só a concessão feita por quem aplica; a ADMIN automática (bootstrap) fica
  END IF;
END $$;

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

-- V1) Função existe, SECURITY DEFINER, VOLATILE, search_path fixo, dono = DONO DEDICADO (E10), diferente do dono de core.pessoa.
SELECT p.oid::regprocedure                           AS funcao,
       p.prosecdef                                   AS security_definer, -- true
       p.provolatile                                 AS volatilidade,     -- v
       p.proconfig                                   AS config,           -- {search_path=pg_catalog, pg_temp}
       pg_catalog.pg_get_userbyid(p.proowner)        AS dono_funcao,      -- gh_dono_editar_meu_contato
       (SELECT pg_catalog.pg_get_userbyid(c.relowner) FROM pg_catalog.pg_class c
         WHERE c.oid = 'core.pessoa'::regclass)      AS dono_pessoa       -- DIFERENTE de dono_funcao
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'core' AND p.proname = 'editar_meu_contato';
-- Esperado: exatamente 1 linha (sem sobrecarga).

-- V1b) ASSERÇÃO (M9): a ACL de EXECUTE é exatamente {dono, app_eventos}; PUBLIC e qualquer outro papel ficam de fora.
SELECT count(*) = 2
       AND count(*) FILTER (WHERE a.grantee = p.proowner) = 1
       AND count(*) FILTER (WHERE a.grantee = 'app_eventos'::regrole::oid) = 1 AS acl_exata   -- true
  FROM pg_catalog.pg_proc p, pg_catalog.aclexplode(p.proacl) a
 WHERE p.oid = 'core.editar_meu_contato(text[], text, text, text, text, text, text, text, text)'::regprocedure
   AND a.privilege_type = 'EXECUTE';

-- V1c) Dono dedicado (E10): atributos e isolamento. Lista TODAS as memberships do dono (como papel e como membro), com admin, inherit e set (P3).
SELECT r.rolname, r.rolcanlogin, r.rolinherit, r.rolsuper, r.rolbypassrls, r.rolcreatedb, r.rolcreaterole, r.rolreplication,
       (SELECT count(*) FROM pg_catalog.pg_class c WHERE c.relowner = r.oid)                          AS objetos_dono
  FROM pg_catalog.pg_roles r WHERE r.rolname = 'gh_dono_editar_meu_contato';
-- Esperado: 1 linha; canlogin, inherit, super, bypassrls, createdb, createrole, replication = false; objetos_dono = 0.
-- (dono só da função; se aparecer objeto, justificar no registro). Não pode ser o dono de eventos.sincronizar_colaborador (0016).

SELECT dono.rolname   AS papel,
       membro.rolname AS membro,
       pg_catalog.pg_get_userbyid(m.grantor) AS concedido_por,
       m.admin_option, m.inherit_option, m.set_option
  FROM pg_catalog.pg_auth_members m
  JOIN pg_catalog.pg_roles dono   ON dono.oid = m.roleid
  JOIN pg_catalog.pg_roles membro ON membro.oid = m.member
 WHERE dono.rolname = 'gh_dono_editar_meu_contato' OR membro.rolname = 'gh_dono_editar_meu_contato'
 ORDER BY 1, 2, 3;
-- Esperado (P3): inherit_option = false e set_option = false em TODAS as linhas.
--   Não superusuário com CREATEROLE aplicou: 1 linha, membro = quem aplicou, admin_option = true, inherit = false, set = false
--     (membership administrativa automática do criador, PG16+; concedida pelo bootstrap superuser). É esperada: permite conceder ou revogar
--     membership do papel e trocar o dono, mas não herda privilégios nem faz SET ROLE.
--   Superusuário aplicou: 0 linhas.
--   Qualquer outra linha, ou inherit/set = true: NÃO aceitar (justificativa registrada, se houver).

-- V1d) ASSERÇÃO (P3): nenhuma membership do dono dedicado com inherit_option ou set_option verdadeiros, e o dono não é membro de ninguém.
SELECT NOT EXISTS (
         SELECT 1 FROM pg_catalog.pg_auth_members m
          WHERE (m.roleid = 'gh_dono_editar_meu_contato'::regrole::oid OR m.member = 'gh_dono_editar_meu_contato'::regrole::oid)
            AND (m.inherit_option OR m.set_option))
   AND NOT EXISTS (
         SELECT 1 FROM pg_catalog.pg_auth_members m
          WHERE m.member = 'gh_dono_editar_meu_contato'::regrole::oid) AS dono_isolado   -- true
;

-- V2) EXECUTE só para app_eventos.
SELECT r.rolname,
       pg_catalog.has_function_privilege(r.rolname,
         'core.editar_meu_contato(text[], text, text, text, text, text, text, text, text)', 'EXECUTE') AS pode_executar
  FROM pg_catalog.pg_roles r
 WHERE r.rolname IN ('app_eventos','app_eventos_leitura','app_eventos_worker','app_eventos_copia',
                     'anon','authenticated','service_role')
 ORDER BY r.rolname;
-- Esperado: true só em app_eventos.

-- V3) Nenhum papel do Eventos nem papel público ganhou UPDATE de coluna em core.pessoa (a escrita é só pela função).
-- O dono dedicado (gh_dono_editar_meu_contato) NÃO entra nesta lista: ele tem UPDATE nas 4 colunas e em atualizado_em (V3b).
SELECT r.rolname, x.col,
       pg_catalog.has_column_privilege(r.rolname, 'core.pessoa', x.col, 'UPDATE') AS update_coluna
  FROM (SELECT rolname FROM pg_catalog.pg_roles UNION ALL SELECT 'public') r
 CROSS JOIN (VALUES ('nome_completo'),('nome_social'),('email'),('telefone'),('atualizado_em')) AS x(col)
 WHERE r.rolname IN ('app_eventos','app_eventos_leitura','app_eventos_worker','app_eventos_copia',
                     'anon','authenticated','service_role','public')
 ORDER BY r.rolname, x.col;
-- Esperado: false em todas as linhas (até 8 papéis x 5 colunas; os papéis que não existirem não aparecem; PUBLIC sempre aparece).

-- V3b) Grants por coluna do DONO DEDICADO: exatamente o necessário (grants diretos ao papel, via ACL das colunas).
SELECT n.nspname || '.' || c.relname AS tabela, a.attname AS coluna, x.privilege_type AS privilegio
  FROM pg_catalog.pg_attribute a
  JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) x
 WHERE x.grantee = 'gh_dono_editar_meu_contato'::regrole::oid
   AND (n.nspname, c.relname) IN (('core','pessoa'),('core','usuario'),('eventos','pessoa_evento'))
 ORDER BY 1, 2, 3;
-- Esperado, exatamente 18 linhas:
--   core.pessoa: SELECT em id, usuario_id, nome_completo, nome_social, email, telefone, ativo, deleted_at (8);
--                UPDATE em nome_completo, nome_social, email, telefone, atualizado_em (5) -> core.pessoa = 13.
--   core.usuario: SELECT em id, ativo, deleted_at (3). eventos.pessoa_evento: SELECT e UPDATE em pessoa_id (2).
--   Total = 18. Fora dessas tabelas: nenhum grant de coluna a mais. Conferir também grants de TABELA inteira (V3c).

-- V3c) O dono dedicado não tem privilégio de TABELA inteira (SELECT/INSERT/UPDATE/DELETE/TRUNCATE) nem CREATE em schema.
SELECT n.nspname || '.' || c.relname AS tabela, x.privilege_type
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL pg_catalog.aclexplode(c.relacl) x
 WHERE x.grantee = 'gh_dono_editar_meu_contato'::regrole::oid
 ORDER BY 1, 2;
-- Esperado: 0 linhas.
SELECT n.nspname AS schema, x.privilege_type
  FROM pg_catalog.pg_namespace n CROSS JOIN LATERAL pg_catalog.aclexplode(n.nspacl) x
 WHERE x.grantee = 'gh_dono_editar_meu_contato'::regrole::oid ORDER BY 1, 2;
-- Esperado: USAGE em core e USAGE em eventos (2 linhas).

-- V4) PUBLIC sem EXECUTE (ACL explícita).
SELECT p.proacl AS acl,
       EXISTS (SELECT 1 FROM pg_catalog.aclexplode(p.proacl) a
                WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE') AS public_executa -- false
  FROM pg_catalog.pg_proc p
 WHERE p.oid = 'core.editar_meu_contato(text[], text, text, text, text, text, text, text, text)'::regprocedure;

-- V5) RLS de core.pessoa, core.usuario e eventos.pessoa_evento continua ligada. Policies novas: SÓ as do dono dedicado.
SELECT n.nspname || '.' || c.relname AS tabela, c.relrowsecurity AS rls_on
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
 WHERE (n.nspname, c.relname) IN (('core','pessoa'),('core','usuario'),('eventos','pessoa_evento'))
 ORDER BY 1;
-- Esperado: 3 linhas, rls_on = true em todas.

-- V5b) ASSERÇÃO: as policies cujo nome começa por editar_meu_contato_dono_ são exatamente 5, todas TO {dono dedicado},
--      e não há outra policy que cite o dono.
SELECT count(*) = 5
       AND bool_and(pol.polroles = ARRAY['gh_dono_editar_meu_contato'::regrole::oid]) AS policies_do_dono_ok   -- true
  FROM pg_catalog.pg_policy pol
 WHERE pol.polname LIKE 'editar\_meu\_contato\_dono\_%';
SELECT n.nspname || '.' || c.relname AS tabela, pol.polname, pol.polcmd,
       (SELECT string_agg(pg_catalog.pg_get_userbyid(x), ',') FROM unnest(pol.polroles) x) AS papeis
  FROM pg_catalog.pg_policy pol
  JOIN pg_catalog.pg_class c ON c.oid = pol.polrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
 WHERE 'gh_dono_editar_meu_contato'::regrole::oid = ANY (pol.polroles)
 ORDER BY 1, 2;
-- Esperado: 5 linhas, todas com papeis = gh_dono_editar_meu_contato:
--   core.pessoa: editar_meu_contato_dono_select (r), editar_meu_contato_dono_update (w);
--   core.usuario: editar_meu_contato_dono_select (r);
--   eventos.pessoa_evento: editar_meu_contato_dono_lock (w), editar_meu_contato_dono_select (r).

-- V6) RLS do dono da função (a dívida C6 das outras tabelas continua; esta função sai dela).
SELECT r.rolname AS dono, r.rolsuper AS superuser, r.rolbypassrls AS bypassrls
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_roles r ON r.oid = p.proowner
 WHERE p.oid = 'core.editar_meu_contato(text[], text, text, text, text, text, text, text, text)'::regprocedure;
-- Esperado: dono = gh_dono_editar_meu_contato, superuser = false, bypassrls = false. Qualquer true = NÃO aceitar.

-- V9) PRÉ-CONDIÇÃO (M5; rodar ANTES de aplicar, e de novo depois): web e worker do Eventos fora do postgres.
-- Só catálogo (pg_stat_activity); não lê dado pessoal. Sem a troca de papel (CDG-20), o REVOKE/GRANT desta função não
-- protege nada, porque o dono executa qualquer função e escreve em qualquer tabela.
SELECT a.usename, a.application_name, count(*) AS conexoes
  FROM pg_catalog.pg_stat_activity a
 WHERE a.datname = pg_catalog.current_database() AND a.backend_type = 'client backend' AND a.pid <> pg_catalog.pg_backend_pid()
 GROUP BY 1, 2 ORDER BY 1, 2;
-- Esperado: nenhuma linha com usename = 'postgres' e application_name do Eventos (web e worker); as do Eventos aparecem
-- como app_eventos, app_eventos_leitura ou app_eventos_worker. Conferir também, pelo caminho REAL do salvar, que
-- `select session_user` devolve app_eventos. Qualquer conexão do Eventos como postgres = NÃO aplicar.
