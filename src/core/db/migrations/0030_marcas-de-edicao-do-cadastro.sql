-- Marcas de edição do Meu cadastro (ADR 0015 §2), fase EXPAND: quatro colunas opcionais em eventos.pessoa_evento.
-- Preenchida = o próprio staff editou aquele campo de core.pessoa e a sincronização com o IAM Control não o sobrescreve
-- mais (regra aplicada em eventos.sincronizar_colaborador, 0031). Quem e quando, com autoria, ficam em registro_acao.
-- Compatível com o código atual: nada lê nem escreve estas colunas até o PR do job e o do Meu cadastro.
-- Privilégios: app_eventos já tem UPDATE na tabela inteira (0005) e app_eventos_leitura SELECT na tabela inteira, que
-- passam a valer para as colunas novas. O worker não recebe nada aqui (ele só executa a função da 0031).
-- Lock: ADD COLUMN sem default é só catálogo (AccessExclusive por milissegundos). lock_timeout 5s: se a tabela estiver
-- presa, a migration falha e desfaz em vez de enfileirar as telas atrás dela.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
ALTER TABLE "eventos"."pessoa_evento" ADD COLUMN IF NOT EXISTS "nome_completo_editado_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "eventos"."pessoa_evento" ADD COLUMN IF NOT EXISTS "nome_social_editado_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "eventos"."pessoa_evento" ADD COLUMN IF NOT EXISTS "email_editado_em" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "eventos"."pessoa_evento" ADD COLUMN IF NOT EXISTS "telefone_editado_em" timestamp with time zone;
