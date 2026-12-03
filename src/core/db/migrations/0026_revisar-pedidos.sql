-- Exceções depois da aprovação (fase 6 das trilhas, dez/2026): a marca "Revisar" no pedido à agência.
-- Quando algo muda depois do pedido (a pessoa saiu da escala, deixou de ir de avião, a data do evento mudou ou o evento
-- foi cancelado), o pedido NÃO é cancelado sozinho: fica marcado até o time alterar, cancelar ou decidir manter.
-- A sincronização (worker) marca os pedidos quando a data muda ou o evento é cancelado no IAM Control.
-- Compatível com o código anterior: as três colunas são opcionais e ficam vazias.
ALTER TABLE "eventos"."pedido_sdc" ADD COLUMN "revisar_motivo" text;--> statement-breakpoint
ALTER TABLE "eventos"."pedido_sdc" ADD COLUMN "revisar_detalhe" text;--> statement-breakpoint
ALTER TABLE "eventos"."pedido_sdc" ADD COLUMN "revisar_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "eventos"."pedido_sdc" ADD CONSTRAINT "pedido_sdc_revisar_check" CHECK (("eventos"."pedido_sdc"."revisar_motivo" IS NULL) = ("eventos"."pedido_sdc"."revisar_em" IS NULL) AND ("eventos"."pedido_sdc"."revisar_motivo" IS NULL OR "eventos"."pedido_sdc"."revisar_motivo" IN ('SAIU_DA_ESCALA', 'DEIXOU_DE_VOAR', 'DATA_DO_EVENTO_MUDOU', 'EVENTO_CANCELADO')) AND ("eventos"."pedido_sdc"."revisar_detalhe" IS NULL OR ("eventos"."pedido_sdc"."revisar_motivo" IS NOT NULL AND length("eventos"."pedido_sdc"."revisar_detalhe") <= 300)) AND ("eventos"."pedido_sdc"."revisar_motivo" IS NULL OR "eventos"."pedido_sdc"."situacao" <> 'CANCELADO'));
--> statement-breakpoint
-- Privilégios: app_eventos já escreve em pedido_sdc inteira. O worker passa a gravar SÓ as três colunas da marca
-- (a leitura veio na 0025); não muda situação, valor nem nada da compra.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'app_eventos_worker') THEN
    RETURN;
  END IF;
  GRANT UPDATE (revisar_motivo, revisar_detalhe, revisar_em) ON eventos.pedido_sdc TO app_eventos_worker;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname = 'eventos' AND tablename = 'pedido_sdc' AND policyname = 'app_eventos_worker_revisar') THEN
    CREATE POLICY app_eventos_worker_revisar ON eventos.pedido_sdc FOR UPDATE TO app_eventos_worker USING (true) WITH CHECK (true);
  END IF;
END $$;
