import type { Client } from "pg";

import { type AceiteDePessoasIam, desvioDaPremissa, type PremissaLida } from "@/modules/demo-seed";

export class RecusaDaPremissa extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "RecusaDaPremissa";
  }
}

/**
 * Agregados só das tabelas que app_eventos_seed já lê. core.pessoa fica na função
 * eventos.seed_precheck (SECURITY DEFINER), não neste SELECT.
 */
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

export type ContagensDaFuncao = {
  sensivel: number;
  mensagens_enviadas_fora_do_seed: number;
  registro_usuario_recente: number;
  pessoas_com_iam: number;
  pessoas_total: number;
};

export type Precheck = PremissaLida & { distribuicao: Record<string, unknown>[] };

function numero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

/** Chama eventos.seed_precheck() da 0030 (SECURITY DEFINER, seis inteiros, só contagens). */
export async function lerPrecheck(cliente: Client, aceite: AceiteDePessoasIam | null = null): Promise<Precheck> {
  await cliente.query("BEGIN READ ONLY");
  try {
    const contagens = await cliente.query<ContagensDaFuncao>("select * from eventos.seed_precheck()");
    const linha = contagens.rows[0];
    if (!linha) throw new RecusaDaPremissa("eventos.seed_precheck() não devolveu linha");
    const distribuicao = await cliente.query<Record<string, unknown>>(CONSULTA_DE_DISTRIBUICAO);
    await cliente.query("ROLLBACK");
    const lida: PremissaLida = {
      sensivel: numero(linha.sensivel),
      mensagensEnviadasForaDoSeed: numero(linha.mensagens_enviadas_fora_do_seed),
      registroAcaoUsuarioRecente: numero(linha.registro_usuario_recente),
      pessoasComIam: numero(linha.pessoas_com_iam),
      pessoasTotal: numero(linha.pessoas_total),
    };
    const desvio = desvioDaPremissa(lida, aceite);
    if (desvio) throw new RecusaDaPremissa(desvio);
    return { ...lida, distribuicao: distribuicao.rows };
  } catch (erro) {
    await cliente.query("ROLLBACK").catch(() => undefined);
    throw erro;
  }
}
