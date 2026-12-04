-- Meta da turma e a função Treinador (ADR 0002 e ADR 0003).
-- Compatível com o código que já está no ar: só acrescenta. O deploy aplica isto antes do código novo.
--   (a) eventos.funcao ganha TREINADOR ("Treinador"), no mesmo estilo da 0021. Não mexe em regra_vagas:
--       a quantidade da vaga automática ainda não foi decidida.
--   (b) eventos.evento ganha meta_turma (integer, nulo, sem default) e publico_origem (text, nulo, sem default).
--       A origem aceita só META, INSCRITOS e MANUAL. Evento que já existe fica com as duas colunas nulas:
--       não há backfill (a meta antiga se perdeu no cálculo, e a edição manual fica para uma etapa seguinte).
-- O tipo da origem não veio fechado no ADR: text + CHECK, como as outras colunas de código deste schema.
-- meta_turma, quando preenchida, é >= 0. Nulo continua valendo: o CHECK do Postgres trata nulo como desconhecido.
-- Cada CHECK entra NOT VALID e é validado em seguida: a validação não pede o lock exclusivo da tabela.
-- app_eventos passa a poder gravar publico_origem (a tela, quando o código novo chegar). meta_turma fica com
-- o worker, que já tem UPDATE na tabela inteira.
ALTER TABLE "eventos"."evento" ADD COLUMN "meta_turma" integer;--> statement-breakpoint
ALTER TABLE "eventos"."evento" ADD COLUMN "publico_origem" text;--> statement-breakpoint
ALTER TABLE "eventos"."evento" ADD CONSTRAINT "evento_meta_turma_check" CHECK ("eventos"."evento"."meta_turma" >= 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "eventos"."evento" VALIDATE CONSTRAINT "evento_meta_turma_check";--> statement-breakpoint
ALTER TABLE "eventos"."evento" ADD CONSTRAINT "evento_publico_origem_check" CHECK ("eventos"."evento"."publico_origem" IS NULL OR "eventos"."evento"."publico_origem" IN ('META', 'INSCRITOS', 'MANUAL')) NOT VALID;--> statement-breakpoint
ALTER TABLE "eventos"."evento" VALIDATE CONSTRAINT "evento_publico_origem_check";--> statement-breakpoint
INSERT INTO eventos.funcao (codigo, nome) VALUES
  ('TREINADOR', 'Treinador')
ON CONFLICT (codigo) DO NOTHING;--> statement-breakpoint
GRANT UPDATE (publico_origem) ON eventos.evento TO app_eventos;
