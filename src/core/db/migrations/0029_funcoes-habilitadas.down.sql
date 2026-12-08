-- Desfaz a 0029. A lista de funções habilitadas se perde com a coluna. regra_vagas fica.
ALTER TABLE "eventos"."tipo_evento" DROP CONSTRAINT IF EXISTS "tipo_evento_funcoes_habilitadas_check";

REVOKE UPDATE (funcoes_habilitadas) ON eventos.tipo_evento FROM app_eventos;

ALTER TABLE "eventos"."tipo_evento" DROP COLUMN IF EXISTS "funcoes_habilitadas";
