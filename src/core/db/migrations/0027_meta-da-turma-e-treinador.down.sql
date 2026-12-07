-- Desfaz a 0027. A meta, a origem e o backfill de MANUAL se perdem com as colunas.
-- expectativa_publico, atualizado_em e o restante da linha de evento ficam. registro_acao não é tocado.
-- regra_vagas não é tocada.
-- Treinador só sai se ninguém o usa: escala.funcao_id é ON DELETE SET NULL (a linha ficaria sem função)
-- e pessoa_funcao é ON DELETE CASCADE (a habilitação se perderia).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM eventos.escala es
    JOIN eventos.funcao f ON f.id = es.funcao_id
    WHERE f.codigo = 'TREINADOR'
  ) THEN
    RAISE EXCEPTION 'Há linha de escala com a função Treinador. Troque a função dessas linhas antes de desfazer.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM eventos.pessoa_funcao pf
    JOIN eventos.funcao f ON f.id = pf.funcao_id
    WHERE f.codigo = 'TREINADOR'
  ) THEN
    RAISE EXCEPTION 'Há pessoa habilitada como Treinador. Retire a habilitação antes de desfazer.';
  END IF;
END $$;

DELETE FROM eventos.funcao WHERE codigo = 'TREINADOR';

REVOKE UPDATE (publico_origem) ON eventos.evento FROM app_eventos;

ALTER TABLE "eventos"."evento" DROP CONSTRAINT IF EXISTS "evento_publico_origem_check";
ALTER TABLE "eventos"."evento" DROP CONSTRAINT IF EXISTS "evento_meta_turma_check";
ALTER TABLE "eventos"."evento" DROP COLUMN IF EXISTS "publico_origem";
ALTER TABLE "eventos"."evento" DROP COLUMN IF EXISTS "meta_turma";
