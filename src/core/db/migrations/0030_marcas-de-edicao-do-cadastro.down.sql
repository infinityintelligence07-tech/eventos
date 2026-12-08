-- Desfaz a 0030 (CONTRACT manual, nunca junto do deploy de código). Perde as marcas: a sincronização volta a poder
-- sobrescrever o que o staff editou. Pré-requisito: a 0031 já desfeita (a função lê estas colunas) e nenhum código
-- no ar lendo ou gravando as marcas.
SET lock_timeout = '5s';
ALTER TABLE "eventos"."pessoa_evento" DROP COLUMN IF EXISTS "telefone_editado_em";
ALTER TABLE "eventos"."pessoa_evento" DROP COLUMN IF EXISTS "email_editado_em";
ALTER TABLE "eventos"."pessoa_evento" DROP COLUMN IF EXISTS "nome_social_editado_em";
ALTER TABLE "eventos"."pessoa_evento" DROP COLUMN IF EXISTS "nome_completo_editado_em";
