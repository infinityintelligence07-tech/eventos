-- Desfaz a 0024. Os voos previstos que ainda não viraram pedido se perdem (quem monta preenche de novo), e o andamento
-- informado pela agência some; os pedidos em si não são tocados.
DROP TABLE IF EXISTS eventos.voo_previsto;

ALTER TABLE "eventos"."pedido_sdc" DROP CONSTRAINT IF EXISTS "pedido_sdc_andamento_motivo_check";
ALTER TABLE "eventos"."pedido_sdc" DROP CONSTRAINT IF EXISTS "pedido_sdc_andamento_check";
ALTER TABLE "eventos"."pedido_sdc" DROP COLUMN IF EXISTS "andamento_motivo";
ALTER TABLE "eventos"."pedido_sdc" DROP COLUMN IF EXISTS "andamento_em";
ALTER TABLE "eventos"."pedido_sdc" DROP COLUMN IF EXISTS "andamento";
