-- Seed de demonstração completo (ADR 0019, revisão de 10/12/2026). O usuário pediu o painel preenchido como se o time
-- inteiro usasse o sistema: o seed passa a criar escala, hotel, carona, custos e disponibilidade, e a mudar o status da
-- escala do evento. A 0030 só deixava inserir em 9 tabelas e não deixava alterar nada.
-- Expand: 2 colunas novas no manifesto e permissões novas para app_eventos_seed. Nenhuma linha existente é alterada aqui.
-- FAIL CLOSED: sem o papel da 0030, aborta antes de qualquer DDL.
DO $$
BEGIN
  IF to_regrole('app_eventos_seed') IS NULL THEN
    RAISE EXCEPTION '0031 abortada: papel app_eventos_seed ausente. Aplique antes a 0030.' USING ERRCODE = 'undefined_object';
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "eventos"."seed_item" DROP CONSTRAINT "seed_item_tabela_check";--> statement-breakpoint
ALTER TABLE "eventos"."seed_item" ADD COLUMN "antes" jsonb;--> statement-breakpoint
ALTER TABLE "eventos"."seed_item" ADD COLUMN "depois" jsonb;--> statement-breakpoint
ALTER TABLE "eventos"."seed_item" ADD CONSTRAINT "seed_item_alteracao_check" CHECK ("eventos"."seed_item"."removido_em" IS NOT NULL OR ("eventos"."seed_item"."tabela" IN ('evento','escala_confirmada')) = ("eventos"."seed_item"."antes" IS NOT NULL AND "eventos"."seed_item"."depois" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "eventos"."seed_item" ADD CONSTRAINT "seed_item_tabela_check" CHECK ("eventos"."seed_item"."tabela" IN ('convocacao','pedido_sdc','trecho_voo','hospedagem','quarto','quarto_ocupante','trilha_escala','mensagem','voo_previsto','escala','local','carona','solicitacao_custo','custo_item','deslocamento','enquete','enquete_evento','disponibilidade','evento','escala_confirmada'));
--> statement-breakpoint
-- Leitura a mais para escolher quem entra em cada vaga (função habilitada, carro) e montar a copy (link de custos).
GRANT SELECT ON eventos.funcao, eventos.pessoa_funcao, eventos.pessoa_veiculo, eventos.configuracao, eventos.hospedagem_pessoa, eventos.regra_custo TO app_eventos_seed;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON eventos.escala, eventos.local, eventos.carona, eventos.solicitacao_custo, eventos.custo_item, eventos.deslocamento,
  eventos.enquete, eventos.enquete_evento, eventos.disponibilidade TO app_eventos_seed;
--> statement-breakpoint
-- quarto_ocupante: a 0030 contava com a cascata do quarto. O seed completo apaga o ocupante antes, para conferir a contagem.
GRANT DELETE ON eventos.quarto_ocupante TO app_eventos_seed;
--> statement-breakpoint
-- As duas únicas alterações em linha que já existia, por coluna: status da escala do evento e confirmação do número de vagas.
GRANT UPDATE (status_escala, aprovado_em, aprovado_por) ON eventos.evento TO app_eventos_seed;
--> statement-breakpoint
GRANT UPDATE (confirmada_em, confirmada_por) ON eventos.escala TO app_eventos_seed;
--> statement-breakpoint
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['funcao','pessoa_funcao','pessoa_veiculo','configuracao','hospedagem_pessoa','regra_custo','carona','custo_item','deslocamento','enquete','enquete_evento','disponibilidade'] LOOP
    EXECUTE format('CREATE POLICY app_eventos_seed_select ON eventos.%I FOR SELECT TO app_eventos_seed USING (true)', t);
  END LOOP;
  -- Tabelas com id próprio: INSERT só de id UUIDv5 (os do seed; os reais são v7), DELETE só de id v5 que está no manifesto vivo.
  FOREACH t IN ARRAY ARRAY['escala','local','carona','solicitacao_custo','custo_item','deslocamento','enquete'] LOOP
    EXECUTE format('CREATE POLICY app_eventos_seed_insert ON eventos.%1$I FOR INSERT TO app_eventos_seed WITH CHECK (substring(%1$I.id::text from 15 for 1) = ''5'')', t);
    EXECUTE format('CREATE POLICY app_eventos_seed_delete ON eventos.%1$I FOR DELETE TO app_eventos_seed USING (substring(%1$I.id::text from 15 for 1) = ''5'' AND EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = %1$L AND s.pk = %1$I.id AND s.removido_em IS NULL))', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- Só escala manual (a sincronização de turmas nunca mexe em linha MANUAL) e só hotel cadastrado pelo Eventos.
CREATE POLICY app_eventos_seed_insert_manual ON eventos.escala AS RESTRICTIVE FOR INSERT TO app_eventos_seed WITH CHECK (origem = 'MANUAL');
--> statement-breakpoint
-- origem e iam_control_endereco_id entram pela linha inteira (to_jsonb), sem prender as colunas: o down da 0018 as remove.
-- Sem a coluna o teste dá nulo e a gravação é recusada.
CREATE POLICY app_eventos_seed_insert_hotel ON eventos.local AS RESTRICTIVE FOR INSERT TO app_eventos_seed
  WITH CHECK (tipo = 'HOTEL' AND to_jsonb(local) ->> 'origem' = 'EVENTOS' AND to_jsonb(local) ? 'iam_control_endereco_id' AND to_jsonb(local) ->> 'iam_control_endereco_id' IS NULL);
--> statement-breakpoint
-- Chave composta: vale a enquete do seed (id v5). Resposta ou vínculo de enquete real nunca passa.
CREATE POLICY app_eventos_seed_insert ON eventos.enquete_evento FOR INSERT TO app_eventos_seed WITH CHECK (substring(enquete_id::text from 15 for 1) = '5');
--> statement-breakpoint
CREATE POLICY app_eventos_seed_delete ON eventos.enquete_evento FOR DELETE TO app_eventos_seed
  USING (substring(enquete_id::text from 15 for 1) = '5'
         AND EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'enquete_evento' AND s.pk = enquete_evento.enquete_id AND s.pk2 = enquete_evento.evento_id AND s.removido_em IS NULL));
--> statement-breakpoint
CREATE POLICY app_eventos_seed_insert ON eventos.disponibilidade FOR INSERT TO app_eventos_seed WITH CHECK (substring(enquete_id::text from 15 for 1) = '5');
--> statement-breakpoint
CREATE POLICY app_eventos_seed_delete ON eventos.disponibilidade FOR DELETE TO app_eventos_seed
  USING (substring(enquete_id::text from 15 for 1) = '5'
         AND EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'disponibilidade' AND s.pk = disponibilidade.evento_id AND s.pk2 = disponibilidade.pessoa_id AND s.removido_em IS NULL));
--> statement-breakpoint
-- Ocupante: só o de quarto do seed (id v5) que está no manifesto vivo. pessoa_id entra pela linha inteira (to_jsonb),
-- sem prender a coluna: o down da 0017 a remove.
CREATE POLICY app_eventos_seed_delete ON eventos.quarto_ocupante FOR DELETE TO app_eventos_seed
  USING (substring(quarto_id::text from 15 for 1) = '5'
         AND EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'quarto_ocupante' AND s.pk = quarto_ocupante.quarto_id AND s.pk2::text = to_jsonb(quarto_ocupante) ->> 'pessoa_id' AND s.removido_em IS NULL));
--> statement-breakpoint
-- UPDATE só na linha que o manifesto vivo aponta. O manifesto é gravado antes, com o valor de antes e o de depois.
CREATE POLICY app_eventos_seed_update ON eventos.evento FOR UPDATE TO app_eventos_seed
  USING (EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'evento' AND s.pk = evento.id AND s.removido_em IS NULL))
  WITH CHECK (EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'evento' AND s.pk = evento.id AND s.removido_em IS NULL));
--> statement-breakpoint
CREATE POLICY app_eventos_seed_update ON eventos.escala FOR UPDATE TO app_eventos_seed
  USING (EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'escala_confirmada' AND s.pk = escala.id AND s.removido_em IS NULL))
  WITH CHECK (EXISTS (SELECT 1 FROM eventos.seed_item s WHERE s.tabela = 'escala_confirmada' AND s.pk = escala.id AND s.removido_em IS NULL));
--> statement-breakpoint
-- Manifesto: id v5, ou uma das tabelas cuja chave é de linha real (voo previsto, resposta de disponibilidade e as duas alterações).
-- Registrar uma linha real aqui não libera o DELETE dela: as políticas de DELETE acima exigem id v5 na própria linha.
DROP POLICY app_eventos_seed_insert ON eventos.seed_item;
--> statement-breakpoint
CREATE POLICY app_eventos_seed_insert ON eventos.seed_item FOR INSERT TO app_eventos_seed
  WITH CHECK (criado_em = pg_catalog.now() AND removido_em IS NULL
              AND (tabela IN ('voo_previsto', 'disponibilidade', 'evento', 'escala_confirmada') OR substring(pk::text from 15 for 1) = '5'));
