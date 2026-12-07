-- Funções habilitadas por tipo de evento (ADR 0013). Compatível com o código atual: só acrescenta.
-- text[] NOT NULL DEFAULT '{}'. No Postgres 16 um default constante não reescreve a tabela.
-- O seed copia os códigos ativos de eventos.funcao. TREINADOR entra só no tipo ASM; IPR fica sem ele.
-- Tipo inativo permanece com {}. O array não tem FK e a ordem do array_agg só deixa o seed estável.
-- lock_timeout de 5s. A última instrução devolve o padrão da sessão para o lote não herdar os 5s.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "eventos"."tipo_evento" ADD COLUMN "funcoes_habilitadas" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
UPDATE eventos.tipo_evento t
   SET funcoes_habilitadas = (
     SELECT coalesce(array_agg(f.codigo ORDER BY f.codigo), '{}')
       FROM eventos.funcao f
      WHERE f.ativo
        AND (f.codigo <> 'TREINADOR' OR t.sigla = 'ASM')
   )
 WHERE t.ativo;--> statement-breakpoint
-- Mesmo modelo da 0005:66-67. SELECT da tabela já existe. O app não cria tipo de evento.
GRANT UPDATE (funcoes_habilitadas) ON eventos.tipo_evento TO app_eventos;--> statement-breakpoint
SET LOCAL lock_timeout = DEFAULT;
