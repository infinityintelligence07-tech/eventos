-- Reverte a 0031. Recusa se ainda houver linha viva das tabelas novas no manifesto (apague antes com demo:limpar).
DO $$
BEGIN
  IF to_regrole('app_eventos_seed') IS NULL THEN
    RAISE EXCEPTION 'down da 0031 abortado: papel app_eventos_seed ausente' USING ERRCODE = 'undefined_object';
  END IF;
  IF EXISTS (SELECT 1 FROM eventos.seed_item WHERE removido_em IS NULL
              AND tabela IN ('escala','local','carona','solicitacao_custo','custo_item','deslocamento','enquete','enquete_evento','disponibilidade','evento','escala_confirmada')) THEN
    RAISE EXCEPTION 'seed_item ainda tem linhas vivas do seed completo; rode a limpeza antes' USING ERRCODE = '55000';
  END IF;
END $$;
DROP POLICY app_eventos_seed_insert ON eventos.seed_item;
CREATE POLICY app_eventos_seed_insert ON eventos.seed_item FOR INSERT TO app_eventos_seed
  WITH CHECK (criado_em = pg_catalog.now() AND removido_em IS NULL AND (tabela = 'voo_previsto' OR substring(pk::text from 15 for 1) = '5'));
DROP POLICY app_eventos_seed_update ON eventos.escala;
DROP POLICY app_eventos_seed_update ON eventos.evento;
DROP POLICY app_eventos_seed_delete ON eventos.quarto_ocupante;
DROP POLICY app_eventos_seed_delete ON eventos.disponibilidade;
DROP POLICY app_eventos_seed_insert ON eventos.disponibilidade;
DROP POLICY app_eventos_seed_delete ON eventos.enquete_evento;
DROP POLICY app_eventos_seed_insert ON eventos.enquete_evento;
DROP POLICY app_eventos_seed_insert_hotel ON eventos.local;
DROP POLICY app_eventos_seed_insert_manual ON eventos.escala;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['escala','local','carona','solicitacao_custo','custo_item','deslocamento','enquete'] LOOP
    EXECUTE format('DROP POLICY app_eventos_seed_delete ON eventos.%I', t);
    EXECUTE format('DROP POLICY app_eventos_seed_insert ON eventos.%I', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['funcao','pessoa_funcao','pessoa_veiculo','configuracao','hospedagem_pessoa','regra_custo','carona','custo_item','deslocamento','enquete','enquete_evento','disponibilidade'] LOOP
    EXECUTE format('DROP POLICY app_eventos_seed_select ON eventos.%I', t);
  END LOOP;
END $$;
REVOKE UPDATE (confirmada_em, confirmada_por) ON eventos.escala FROM app_eventos_seed;
REVOKE UPDATE (status_escala, aprovado_em, aprovado_por) ON eventos.evento FROM app_eventos_seed;
REVOKE DELETE ON eventos.quarto_ocupante FROM app_eventos_seed;
REVOKE INSERT, DELETE ON eventos.escala, eventos.local, eventos.solicitacao_custo FROM app_eventos_seed;
REVOKE ALL ON eventos.carona, eventos.custo_item, eventos.deslocamento, eventos.enquete, eventos.enquete_evento, eventos.disponibilidade FROM app_eventos_seed;
REVOKE ALL ON eventos.funcao, eventos.pessoa_funcao, eventos.pessoa_veiculo, eventos.configuracao, eventos.hospedagem_pessoa, eventos.regra_custo FROM app_eventos_seed;
ALTER TABLE eventos.seed_item DROP CONSTRAINT seed_item_alteracao_check;
ALTER TABLE eventos.seed_item DROP CONSTRAINT seed_item_tabela_check;
ALTER TABLE eventos.seed_item DROP COLUMN depois;
ALTER TABLE eventos.seed_item DROP COLUMN antes;
-- NOT VALID: os itens já removidos das tabelas novas continuam no manifesto como histórico; a regra antiga volta a valer
-- para toda linha nova, sem apagar o registro do que o seed completo fez e desfez.
ALTER TABLE eventos.seed_item ADD CONSTRAINT seed_item_tabela_check CHECK (tabela IN ('convocacao','pedido_sdc','trecho_voo','hospedagem','quarto','quarto_ocupante','trilha_escala','mensagem','voo_previsto')) NOT VALID;
