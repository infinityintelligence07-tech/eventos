import type { Client } from "pg";

import { desvioDaPremissa, DIAS_DE_USUARIO_RECENTE, type PremissaLida } from "@/modules/demo-seed";

export class RecusaDaPremissa extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "RecusaDaPremissa";
  }
}

/** A consulta de distribuição do Dados, só agregados. Roda em transação somente leitura. */
const CONSULTA_DE_DISTRIBUICAO = `
SELECT 'evento_mes_status' secao, to_char(inicio AT TIME ZONE 'America/Sao_Paulo','YYYY-MM') k1, status k2, status_escala k3, count(*) n
  FROM eventos.evento WHERE deleted_at IS NULL GROUP BY 2,3,4
UNION ALL
SELECT 'escala_por_status', s.status, NULL, NULL, count(*) FROM eventos.escala s WHERE s.deleted_at IS NULL GROUP BY 2
UNION ALL
SELECT 'alvos_que_encaixam_sem_UPDATE',
       CASE WHEN e.fim < now() THEN 'PASSADO' WHEN e.inicio <= now() THEN 'CORRENTE' ELSE 'FUTURO' END, e.status_escala,
       CASE WHEN e.status = 'CANCELADO' THEN 'cancelado' ELSE 'ativo' END, count(DISTINCT e.id)
  FROM eventos.evento e JOIN eventos.escala s ON s.evento_id = e.id AND s.deleted_at IS NULL
 WHERE e.deleted_at IS NULL AND e.inicio BETWEEN now() - interval '180 days' AND now() + interval '28 days' GROUP BY 2,3,4
UNION ALL
SELECT 'pessoas', CASE WHEN p.usuario_id IS NULL THEN 'sem_usuario' ELSE 'com_usuario' END, CASE WHEN p.ativo THEN 'ativa' ELSE 'inativa' END,
       CASE WHEN pe.pessoa_id IS NULL THEN 'sem_pessoa_evento' ELSE 'com_pessoa_evento' END, count(*)
  FROM core.pessoa p LEFT JOIN eventos.pessoa_evento pe ON pe.pessoa_id = p.id WHERE p.deleted_at IS NULL GROUP BY 2,3,4
UNION ALL
SELECT 'local_por_tipo', l.tipo, l.origem, NULL, count(*) FROM eventos.local l WHERE l.deleted_at IS NULL GROUP BY 2,3
UNION ALL
SELECT 'convocacao_por_status', c.status, NULL, NULL, count(*) FROM eventos.convocacao c GROUP BY 2
UNION ALL
SELECT 'trilha_status_tipo', t.status, t.tipo, NULL, count(*) FROM eventos.trilha_escala t GROUP BY 2,3
UNION ALL
SELECT 'pedido_sdc', p.tipo, p.situacao, coalesce(p.andamento,'-'), count(*) FROM eventos.pedido_sdc p GROUP BY 2,3,4
UNION ALL
SELECT 'faixa_pedido_sdc_referencia', min(referencia), max(referencia), NULL, count(*) FROM eventos.pedido_sdc
UNION ALL
SELECT 'escala_funcao_cargo', (funcao_id IS NOT NULL)::text, origem, NULL, count(*) FROM eventos.escala WHERE deleted_at IS NULL GROUP BY 2,3
ORDER BY 1,2,3,4
`;

export type Precheck = PremissaLida & { distribuicao: Record<string, unknown>[] };

function numero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

/** Lê os agregados e aborta se a premissa "sem dado real" não se sustenta. Não grava nada. */
export async function lerPrecheck(cliente: Client): Promise<Precheck> {
  await cliente.query("BEGIN READ ONLY");
  try {
    const sensivel = await cliente.query<{ n: string }>(
      `select (
         (select count(*) from sensivel.pessoa_dado_sensivel)
         + (select count(*) from sensivel.pessoa_dados_bancarios)
         + (select count(*) from sensivel.pessoa_documento)
       )::int as n`,
    );
    const enviadas = await cliente.query<{ n: string }>(
      `select count(*)::int as n from eventos.mensagem m
        where m.status = 'ENVIADA'
          and not exists (
            select 1 from eventos.seed_item s
             where s.tabela = 'mensagem' and s.pk = m.id and s.removido_em is null
          )`,
    );
    const recentes = await cliente.query<{ n: string }>(
      `select count(*)::int as n from eventos.registro_acao r
        where r.origem = 'USUARIO'
          and r.acao not like 'SEED_DEMO%'
          and r.criado_em > now() - ($1::int * interval '1 day')`,
      [DIAS_DE_USUARIO_RECENTE],
    );
    const distribuicao = await cliente.query<Record<string, unknown>>(CONSULTA_DE_DISTRIBUICAO);
    await cliente.query("ROLLBACK");
    const lida: PremissaLida = {
      sensivel: numero(sensivel.rows[0]?.n),
      mensagensEnviadasForaDoSeed: numero(enviadas.rows[0]?.n),
      registroAcaoUsuarioRecente: numero(recentes.rows[0]?.n),
    };
    const desvio = desvioDaPremissa(lida);
    if (desvio) throw new RecusaDaPremissa(desvio);
    return { ...lida, distribuicao: distribuicao.rows };
  } catch (erro) {
    await cliente.query("ROLLBACK").catch(() => undefined);
    throw erro;
  }
}
