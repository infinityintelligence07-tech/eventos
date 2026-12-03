-- Desfaz a 0023. As trilhas somem; o status da escala do evento (evento.status_escala) não foi mexido e continua valendo.
DROP TABLE IF EXISTS eventos.trilha_escala;

-- O histórico é só de inclusão: as linhas de TRILHA_ESCALA já gravadas ficam. NOT VALID deixa o CHECK antigo voltar sem
-- conferir essas linhas; as novas voltam a ser recusadas.
ALTER TABLE "eventos"."registro_acao" DROP CONSTRAINT IF EXISTS "registro_acao_entidade_check",
  ADD CONSTRAINT "registro_acao_entidade_check" CHECK ("entidade" IN ('ESCALA_DO_EVENTO', 'CONVOCACAO', 'MENSAGEM', 'DISPONIBILIDADE', 'SOLICITACAO_CUSTO', 'COMPROVANTE_CUSTO', 'PEDIDO_SDC', 'HOSPEDAGEM', 'CARONA', 'REGRA_CUSTO', 'MODELO_COPY', 'TIPO_EVENTO', 'CONFIGURACAO', 'PESSOA', 'LOCAL', 'ENQUETE', 'EVENTO', 'VAGA')) NOT VALID;
