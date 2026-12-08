-- Vagas de Treinador por evento (ADR 0013). Compatível com o código que já está no ar: só acrescenta.
-- integer nulo, sem DEFAULT. O ADD COLUMN não reescreve a tabela. Sem valor, não gera vaga.
-- Quando preenchida, fica entre 1 e 500. Nulo continua valendo.
-- A tabela de evento já tem linhas. O CHECK entra NOT VALID (ACCESS EXCLUSIVE só de catálogo, sem varrer)
-- e o VALIDATE vem em seguida. A coluna nova é toda nula, então a varredura não acha violação e é barata.
-- O drizzle-orm 0.45 aplica o lote numa transação só: o ACCESS EXCLUSIVE do ADD COLUMN dura até o COMMIT,
-- e o VALIDATE não abre a tabela antes disso. O split deixa a varredura num comando próprio.
-- lock_timeout de 5s enquanto esta migration roda. A última instrução devolve o padrão da sessão,
-- para as migrations seguintes do mesmo lote não herdarem os 5s.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
-- app_eventos já tem SELECT na tabela (0005). Não há INSERT em eventos.evento. Só o UPDATE por coluna entra,
-- no mesmo modelo de 0005:66-67. O worker já tem UPDATE na tabela inteira (0009).
ALTER TABLE "eventos"."evento" ADD COLUMN "vagas_treinador" integer;--> statement-breakpoint
ALTER TABLE "eventos"."evento" ADD CONSTRAINT "evento_vagas_treinador_check" CHECK ("eventos"."evento"."vagas_treinador" IS NULL OR "eventos"."evento"."vagas_treinador" BETWEEN 1 AND 500) NOT VALID;--> statement-breakpoint
ALTER TABLE "eventos"."evento" VALIDATE CONSTRAINT "evento_vagas_treinador_check";--> statement-breakpoint
GRANT UPDATE (vagas_treinador) ON eventos.evento TO app_eventos;--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
