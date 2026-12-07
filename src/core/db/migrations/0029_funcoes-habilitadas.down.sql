-- Desfaz a 0029. A lista de funções habilitadas se perde com a coluna. regra_vagas fica.
REVOKE UPDATE (funcoes_habilitadas) ON eventos.tipo_evento FROM app_eventos;

ALTER TABLE "eventos"."tipo_evento" DROP COLUMN IF EXISTS "funcoes_habilitadas";
