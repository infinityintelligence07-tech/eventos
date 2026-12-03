-- Desfaz a 0026. As marcas "Revisar" se perdem (os pedidos em si não são tocados) e o worker volta a só ler pedido_sdc.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos_worker') THEN
    DROP POLICY IF EXISTS app_eventos_worker_revisar ON eventos.pedido_sdc;
    REVOKE UPDATE (revisar_motivo, revisar_detalhe, revisar_em) ON eventos.pedido_sdc FROM app_eventos_worker;
  END IF;
END $$;

ALTER TABLE "eventos"."pedido_sdc" DROP CONSTRAINT IF EXISTS "pedido_sdc_revisar_check";
ALTER TABLE "eventos"."pedido_sdc" DROP COLUMN IF EXISTS "revisar_em";
ALTER TABLE "eventos"."pedido_sdc" DROP COLUMN IF EXISTS "revisar_detalhe";
ALTER TABLE "eventos"."pedido_sdc" DROP COLUMN IF EXISTS "revisar_motivo";
