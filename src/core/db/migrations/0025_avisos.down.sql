-- Desfaz a 0025. Os avisos e as marcas de lido se perdem; nada do que eles avisavam é tocado (trilhas, pedidos e o
-- histórico continuam como estão). O worker volta a ler só o que a 0009 dava.
DROP TABLE IF EXISTS eventos.aviso_lido;
DROP TABLE IF EXISTS eventos.aviso;

DO $$
DECLARE t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos_worker') THEN
    RETURN;
  END IF;
  FOREACH t IN ARRAY ARRAY['trilha_escala', 'pedido_sdc', 'voo_previsto', 'hospedagem', 'hospedagem_pessoa', 'quarto', 'quarto_ocupante', 'configuracao'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS app_eventos_worker_select ON eventos.%I', t);
    EXECUTE format('REVOKE SELECT ON eventos.%I FROM app_eventos_worker', t);
  END LOOP;
END $$;
