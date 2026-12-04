-- Vagas de Treinador por evento (ADR 0012 proposto, opção 2).
-- A quantidade é configurável por evento e não tem valor padrão. Sem valor, não gera vaga:
-- a coluna nasce nula e esta migration não preenche nenhuma linha. Não mexe em regra_vagas
-- nem na função TREINADOR (isso ficou na 0027).
-- integer nulo, sem DEFAULT. Esse ADD COLUMN é só catálogo: não reescreve a tabela.
-- O CHECK aceita nulo, zero e positivo. Entra NOT VALID e é validado em seguida, no mesmo modelo
-- de evento_meta_turma_check (0027). Isso não solta o ACCESS EXCLUSIVE antes do commit: o drizzle-orm
-- 0.45 aplica todas as migrations pendentes numa transação só, e o lock do ADD COLUMN dura até esse COMMIT.
-- lock_timeout de 5s enquanto esta migration roda: se o lock exclusivo não sair nesse prazo, o lote inteiro desfaz.
-- A última instrução devolve o padrão da sessão, para as migrations seguintes do mesmo lote não herdarem os 5s.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
-- Privilégio, no modelo da 0005 (linhas 64 e 66-67) e da 0027 (publico_origem):
-- app_eventos já tem SELECT na tabela eventos.evento inteira. Privilégio de tabela cobre coluna nova,
-- então não há GRANT SELECT por coluna. O app não cria evento (não tem INSERT na tabela, e a 0005
-- também não concede INSERT por coluna em evento), então não há GRANT INSERT. Só o UPDATE por coluna
-- precisa entrar na lista, porque o app não tem UPDATE na tabela inteira.
-- app_eventos_worker já tem SELECT, INSERT e UPDATE na tabela inteira (0009): a coluna nova já é dele.
ALTER TABLE "eventos"."evento" ADD COLUMN "vagas_treinador" integer;--> statement-breakpoint
ALTER TABLE "eventos"."evento" ADD CONSTRAINT "evento_vagas_treinador_check" CHECK ("eventos"."evento"."vagas_treinador" IS NULL OR "eventos"."evento"."vagas_treinador" >= 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "eventos"."evento" VALIDATE CONSTRAINT "evento_vagas_treinador_check";--> statement-breakpoint
GRANT UPDATE (vagas_treinador) ON eventos.evento TO app_eventos;--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
