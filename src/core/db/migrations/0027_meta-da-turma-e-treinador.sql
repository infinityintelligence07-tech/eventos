-- Meta da turma e a função Treinador (ADR 0002 e ADR 0003).
-- Compatível com o código que já está no ar: só acrescenta. O deploy aplica isto antes do código novo.
--   (a) eventos.funcao ganha TREINADOR ("Treinador"), no mesmo estilo da 0021. Não mexe em regra_vagas:
--       a quantidade da vaga automática ainda não foi decidida.
--   (b) eventos.evento ganha meta_turma (integer, nulo, sem default) e publico_origem (text, nulo, sem default).
--       A origem aceita só META, INSCRITOS e MANUAL. meta_turma fica nula. publico_origem vira MANUAL só no
--       evento cujo histórico mostra que o público foi editado; os demais ficam nulos para a sincronização.
-- O tipo da origem não veio fechado no ADR: text + CHECK, como as outras colunas de código deste schema.
-- meta_turma, quando preenchida, é >= 0. Nulo continua valendo: o CHECK do Postgres trata nulo como desconhecido.
-- Cada CHECK entra NOT VALID e é validado em seguida. Isso não solta o ACCESS EXCLUSIVE antes do commit:
-- o drizzle-orm 0.45 aplica todas as migrations pendentes numa transação só, e o lock do ADD COLUMN dura
-- até esse COMMIT.
-- lock_timeout de 5s enquanto esta migration roda: se o lock exclusivo não sair nesse prazo, o lote inteiro desfaz.
-- A última instrução devolve o padrão da sessão, para as migrations seguintes do mesmo lote não herdarem os 5s.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
-- app_eventos passa a poder gravar publico_origem (a tela, quando o código novo chegar). meta_turma fica com
-- o worker, que já tem UPDATE na tabela inteira.
ALTER TABLE "eventos"."evento" ADD COLUMN "meta_turma" integer;--> statement-breakpoint
ALTER TABLE "eventos"."evento" ADD COLUMN "publico_origem" text;--> statement-breakpoint
ALTER TABLE "eventos"."evento" ADD CONSTRAINT "evento_meta_turma_check" CHECK ("eventos"."evento"."meta_turma" >= 0) NOT VALID;--> statement-breakpoint
ALTER TABLE "eventos"."evento" VALIDATE CONSTRAINT "evento_meta_turma_check";--> statement-breakpoint
ALTER TABLE "eventos"."evento" ADD CONSTRAINT "evento_publico_origem_check" CHECK ("eventos"."evento"."publico_origem" IS NULL OR "eventos"."evento"."publico_origem" IN ('META', 'INSCRITOS', 'MANUAL')) NOT VALID;--> statement-breakpoint
ALTER TABLE "eventos"."evento" VALIDATE CONSTRAINT "evento_publico_origem_check";--> statement-breakpoint
-- Backfill do ADR 0002, depois do VALIDATE. A validação percorre a coluna ainda toda nula (barata) e o
-- CHECK já recusa valor fora da lista neste UPDATE. Não mexe em expectativa_publico nem em atualizado_em
-- e não grava registro_acao: é correção de schema, não ação do time.
-- Formato único desde 0709058 (resumo-do-evento.ts e evento-repository.ts): dados.de e dados.para são
-- objetos com expectativaPublico e pessoasNaFila. O id do evento está em entidade_id e em evento_id.
-- "Mexeu no público" = os dois expectativaPublico diferem. A ação que só muda a fila não marca.
-- Idempotente: a segunda rodada não alcança linha que já deixou de ser nula (MANUAL, META ou INSCRITOS).
-- O UPDATE é o mesmo de antes; o bloco só conta as linhas e avisa. Não grava registro_acao.
DO $$
DECLARE
  n integer;
BEGIN
  UPDATE eventos.evento e
     SET publico_origem = 'MANUAL'
   WHERE e.publico_origem IS NULL
     AND EXISTS (
       SELECT 1
         FROM eventos.registro_acao r
        WHERE r.entidade = 'EVENTO'
          AND r.acao = 'DADOS_DO_EVENTO_ALTERADOS'
          AND r.evento_id = e.id
          AND r.entidade_id = e.id
          AND (r.dados -> 'de' -> 'expectativaPublico') IS DISTINCT FROM (r.dados -> 'para' -> 'expectativaPublico')
     );
  GET DIAGNOSTICS n = ROW_COUNT;
  RAISE NOTICE '0027 backfill MANUAL: % evento(s)', n;
END $$;--> statement-breakpoint
INSERT INTO eventos.funcao (codigo, nome) VALUES
  ('TREINADOR', 'Treinador')
ON CONFLICT (codigo) DO NOTHING;--> statement-breakpoint
GRANT UPDATE (publico_origem) ON eventos.evento TO app_eventos;--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
