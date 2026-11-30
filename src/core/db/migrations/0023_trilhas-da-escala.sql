-- Trilhas da escala (nov/2026): o evento passa a ter até duas trilhas, COM_VOO (quem vai de avião) e SEM_VOO (os demais),
-- cada uma com os seus prazos, contados do começo do evento (com voo: libera em D-100, envia até D-95, aprova até D-90;
-- sem voo: D-40, D-37 e D-35). Os dias ficam em eventos.configuracao (chaves prazo_*); sem valor, vale o padrão do código.
-- Nesta fase a escala continua sendo enviada e aprovada por inteiro: cada ação do evento é levada para as duas trilhas.
-- Compatível com o código anterior: ele não lê a tabela nova, e o CHECK do histórico só ganha um valor.
CREATE TABLE "eventos"."trilha_escala" (
	"id" uuid PRIMARY KEY DEFAULT public.uuid_v7() NOT NULL,
	"evento_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"status" text DEFAULT 'EM_MONTAGEM' NOT NULL,
	"enviada_em" timestamp with time zone,
	"enviada_por" uuid,
	"aprovada_em" timestamp with time zone,
	"aprovada_por" uuid,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"atualizado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "trilha_escala_evento_tipo_unique" UNIQUE("evento_id","tipo"),
	CONSTRAINT "trilha_escala_tipo_check" CHECK ("eventos"."trilha_escala"."tipo" IN ('COM_VOO', 'SEM_VOO')),
	CONSTRAINT "trilha_escala_status_check" CHECK ("eventos"."trilha_escala"."status" IN ('EM_MONTAGEM', 'AGUARDANDO_APROVACAO', 'DEVOLVIDA', 'APROVADA')),
	CONSTRAINT "trilha_escala_aprovacao_check" CHECK (("eventos"."trilha_escala"."status" = 'APROVADA') = ("eventos"."trilha_escala"."aprovada_em" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "eventos"."registro_acao" DROP CONSTRAINT "registro_acao_entidade_check";--> statement-breakpoint
ALTER TABLE "eventos"."trilha_escala" ADD CONSTRAINT "trilha_escala_evento_id_evento_id_fk" FOREIGN KEY ("evento_id") REFERENCES "eventos"."evento"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos"."trilha_escala" ADD CONSTRAINT "trilha_escala_enviada_por_usuario_id_fk" FOREIGN KEY ("enviada_por") REFERENCES "core"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "eventos"."trilha_escala" ADD CONSTRAINT "trilha_escala_aprovada_por_usuario_id_fk" FOREIGN KEY ("aprovada_por") REFERENCES "core"."usuario"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trilha_escala_status_idx" ON "eventos"."trilha_escala" USING btree ("status");--> statement-breakpoint
CREATE INDEX "trilha_escala_enviada_por_idx" ON "eventos"."trilha_escala" USING btree ("enviada_por");--> statement-breakpoint
CREATE INDEX "trilha_escala_aprovada_por_idx" ON "eventos"."trilha_escala" USING btree ("aprovada_por");--> statement-breakpoint
ALTER TABLE "eventos"."registro_acao" ADD CONSTRAINT "registro_acao_entidade_check" CHECK ("eventos"."registro_acao"."entidade" IN ('ESCALA_DO_EVENTO', 'CONVOCACAO', 'MENSAGEM', 'DISPONIBILIDADE', 'SOLICITACAO_CUSTO', 'COMPROVANTE_CUSTO', 'PEDIDO_SDC', 'HOSPEDAGEM', 'CARONA', 'REGRA_CUSTO', 'MODELO_COPY', 'TIPO_EVENTO', 'CONFIGURACAO', 'PESSOA', 'LOCAL', 'ENQUETE', 'EVENTO', 'VAGA', 'TRILHA_ESCALA'));
--> statement-breakpoint
-- DADOS: as escalas que já saíram da montagem ganham as duas trilhas, no mesmo status do evento (COMUNICADA é do evento:
-- para a trilha, é aprovada). Quem está em montagem não precisa de linha: trilha sem linha está EM_MONTAGEM. Masterclass
-- fica de fora (não passa por aprovação). O envio vem do último ENVIADA_APROVACAO do histórico, quando existe.
INSERT INTO eventos.trilha_escala (evento_id, tipo, status, enviada_em, enviada_por, aprovada_em, aprovada_por)
SELECT e.id,
       t.tipo,
       CASE e.status_escala WHEN 'COMUNICADA' THEN 'APROVADA' ELSE e.status_escala END,
       envio.criado_em,
       envio.usuario_id,
       CASE WHEN e.status_escala IN ('APROVADA', 'COMUNICADA') THEN e.aprovado_em END,
       CASE WHEN e.status_escala IN ('APROVADA', 'COMUNICADA') THEN e.aprovado_por END
  FROM eventos.evento e
 CROSS JOIN (VALUES ('COM_VOO'), ('SEM_VOO')) AS t(tipo)
  LEFT JOIN eventos.tipo_evento te ON te.id = e.tipo_evento_id
  LEFT JOIN LATERAL (
         SELECT r.criado_em, r.usuario_id
           FROM eventos.registro_acao r
          WHERE r.entidade = 'ESCALA_DO_EVENTO' AND r.entidade_id = e.id AND r.acao = 'ENVIADA_APROVACAO'
          ORDER BY r.criado_em DESC
          LIMIT 1) envio ON true
 WHERE e.deleted_at IS NULL
   AND e.status_escala IN ('AGUARDANDO_APROVACAO', 'DEVOLVIDA', 'APROVADA', 'COMUNICADA')
   AND te.sigla IS DISTINCT FROM 'MC'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- RLS e privilégios (0005): o app cria e atualiza as trilhas junto com a escala; as páginas só leem. O worker não mexe
-- em trilha (a sincronização não envia nem aprova escala).
ALTER TABLE eventos.trilha_escala ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON eventos.trilha_escala TO app_eventos;
--> statement-breakpoint
GRANT SELECT ON eventos.trilha_escala TO app_eventos_leitura;
--> statement-breakpoint
CREATE POLICY app_eventos_escrita ON eventos.trilha_escala FOR ALL TO app_eventos USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY app_eventos_leitura_select ON eventos.trilha_escala FOR SELECT TO app_eventos_leitura USING (true);
