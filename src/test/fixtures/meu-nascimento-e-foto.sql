-- Só o banco de teste do Eventos (criarBancoDeTeste). Não é migration e não entra no journal.
-- O papel app_eventos_leitura nasce na migration 0005; a pré-checagem abaixo aborta se ele não existir.
-- O consumo (setting de transação + SELECT) fica no repositório de nascimento e foto, não neste arquivo.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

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
