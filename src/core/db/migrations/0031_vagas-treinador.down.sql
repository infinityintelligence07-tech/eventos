-- Desfaz a 0031. O valor de vagas_treinador se perde com a coluna. O restante da linha de evento fica.
-- regra_vagas e a função TREINADOR não são tocadas.
-- REVOKE não tem IF EXISTS; é idempotente se o privilégio já não estiver concedido, e roda antes do DROP
-- porque a coluna ainda precisa existir.
REVOKE UPDATE (vagas_treinador) ON eventos.evento FROM app_eventos;

ALTER TABLE "eventos"."evento" DROP CONSTRAINT IF EXISTS "evento_vagas_treinador_check";
ALTER TABLE "eventos"."evento" DROP COLUMN IF EXISTS "vagas_treinador";
