-- Desfaz a 0028. O valor de vagas_treinador se perde com a coluna. O restante da linha fica.
ALTER TABLE "eventos"."evento" DROP CONSTRAINT IF EXISTS "evento_vagas_treinador_check";

REVOKE UPDATE (vagas_treinador) ON eventos.evento FROM app_eventos;

ALTER TABLE "eventos"."evento" DROP COLUMN IF EXISTS "vagas_treinador";
