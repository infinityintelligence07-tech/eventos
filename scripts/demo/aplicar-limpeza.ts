import { randomUUID } from "node:crypto";
import type { Client } from "pg";

import { ACAO_LIMPO, type ContextoDaAuditoria, dadosDaLimpeza, deveRegistrarAuditoria } from "@/modules/demo-seed";

import { transacaoDoSeed, validarAtor } from "./sessao";

export type Bloqueio = { tipo: "registro_acao" | "dependente" | "notificacao"; n: number };

export type RelatorioDeLimpeza = {
  contagens: Record<string, number>;
  bloqueios: Bloqueio[];
  removidos: number;
  auditoria: boolean;
};

const CONTAGENS = `select tabela, count(*)::int as n from eventos.seed_item where removido_em is null group by tabela`;

const BLOQUEIO_HISTORICO = `
select count(*)::int as n from eventos.registro_acao r
 where r.acao not like 'SEED_DEMO%'
   and r.entidade_id in (select pk from eventos.seed_item where removido_em is null and tabela not in ('voo_previsto', 'quarto_ocupante'))`;

const BLOQUEIO_DEPENDENTE = `
select (
  (select count(*) from eventos.mensagem x
    where x.convocacao_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'convocacao')
      and x.id not in (select pk from eventos.seed_item where removido_em is null and tabela = 'mensagem'))
  + (select count(*) from eventos.presenca x
      where x.convocacao_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'convocacao'))
  + (select count(*) from eventos.pedido_sdc x
      where x.convocacao_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'convocacao')
        and x.id not in (select pk from eventos.seed_item where removido_em is null and tabela = 'pedido_sdc'))
  + (select count(*) from eventos.solicitacao_custo x
      where x.convocacao_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'convocacao'))
  + (select count(*) from eventos.quarto_ocupante x
      where (x.convocacao_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'convocacao')
          or x.quarto_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'quarto'))
        and not exists (
          select 1 from eventos.seed_item s
           where s.removido_em is null and s.tabela = 'quarto_ocupante' and s.pk = x.quarto_id and s.pk2 = x.pessoa_id))
  + (select count(*) from eventos.hospedagem x
      where x.pedido_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'pedido_sdc'))
)::int as n`;

/** Apaga só ids do manifesto, na ordem reversa, e aborta com 55000 se a contagem ou um bloqueio não fechar. */
const APAGAR = `
do $limpeza$
declare n bigint; c bigint; t text;
        ordem text[] := array['mensagem','trecho_voo','pedido_sdc','quarto','hospedagem','voo_previsto','trilha_escala','convocacao'];
begin
  select count(*) into n from eventos.registro_acao r
   where r.acao not like 'SEED_DEMO%'
     and r.entidade_id in (select pk from eventos.seed_item where removido_em is null and tabela not in ('voo_previsto','quarto_ocupante'));
  if n > 0 then
    raise exception 'limpeza abortada: % linha(s) de registro_acao apontam para linhas do manifesto', n using errcode = '55000';
  end if;
  select count(*) into n from eventos.mensagem x
   where x.convocacao_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'convocacao')
     and x.id not in (select pk from eventos.seed_item where removido_em is null and tabela = 'mensagem');
  select n + count(*) into n from eventos.presenca x
   where x.convocacao_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'convocacao');
  select n + count(*) into n from eventos.pedido_sdc x
   where x.convocacao_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'convocacao')
     and x.id not in (select pk from eventos.seed_item where removido_em is null and tabela = 'pedido_sdc');
  select n + count(*) into n from eventos.solicitacao_custo x
   where x.convocacao_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'convocacao');
  select n + count(*) into n from eventos.quarto_ocupante x
   where (x.convocacao_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'convocacao')
       or x.quarto_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'quarto'))
     and not exists (select 1 from eventos.seed_item where removido_em is null and tabela = 'quarto_ocupante' and pk = x.quarto_id and pk2 = x.pessoa_id);
  select n + count(*) into n from eventos.hospedagem x
   where x.pedido_id in (select pk from eventos.seed_item where removido_em is null and tabela = 'pedido_sdc');
  if n > 0 then
    raise exception 'limpeza abortada: % linha(s) fora do manifesto dependem de linhas do manifesto', n using errcode = '55000';
  end if;
  foreach t in array ordem loop
    if t = 'voo_previsto' then
      delete from eventos.voo_previsto v
       where (v.evento_id, v.pessoa_id) in (select pk, pk2 from eventos.seed_item where removido_em is null and tabela = 'voo_previsto');
    else
      execute format('delete from eventos.%I x where x.id in (select pk from eventos.seed_item where removido_em is null and tabela = %L)', t, t);
    end if;
    get diagnostics n = row_count;
    select count(*) into c from eventos.seed_item where removido_em is null and tabela = t;
    if n <> c then
      raise exception 'limpeza abortada: % apagou % linhas, manifesto tem %', t, n, c using errcode = '55000';
    end if;
  end loop;
  select count(*) into n from eventos.quarto_ocupante x
   where exists (select 1 from eventos.seed_item where removido_em is null and tabela = 'quarto_ocupante' and pk = x.quarto_id and pk2 = x.pessoa_id);
  if n > 0 then
    raise exception 'limpeza abortada: ocupantes não saíram em cascata' using errcode = '55000';
  end if;
end
$limpeza$`;

async function contagensEBloqueios(cliente: Client): Promise<{ contagens: Record<string, number>; bloqueios: Bloqueio[]; total: number }> {
  const contagensLidas = await cliente.query<{ tabela: string; n: number }>(CONTAGENS);
  const contagens: Record<string, number> = {};
  let total = 0;
  for (const linha of contagensLidas.rows) {
    contagens[linha.tabela] = linha.n;
    total += linha.n;
  }
  const historico = await cliente.query<{ n: number }>(BLOQUEIO_HISTORICO);
  const dependente = await cliente.query<{ n: number }>(BLOQUEIO_DEPENDENTE);
  const bloqueios: Bloqueio[] = [];
  const nHistorico = historico.rows[0]?.n ?? 0;
  const nDependente = dependente.rows[0]?.n ?? 0;
  if (nHistorico > 0) bloqueios.push({ tipo: "registro_acao", n: nHistorico });
  if (nDependente > 0) bloqueios.push({ tipo: "dependente", n: nDependente });
  const notificacao = await cliente.query<{ n: number }>("select notificacoes_em_convocacao_semeada as n from eventos.seed_precheck()");
  const nNotificacao = notificacao.rows[0]?.n ?? 0;
  if (nNotificacao > 0) bloqueios.push({ tipo: "notificacao", n: nNotificacao });
  return { contagens, bloqueios, total };
}

/** Dry-run: contagem por tabela e bloqueios, sem apagar. Roda como o papel do seed, só com SELECT. */
export async function dryRunDaLimpeza(cliente: Client): Promise<RelatorioDeLimpeza> {
  return transacaoDoSeed(cliente, async () => {
    const lido = await contagensEBloqueios(cliente);
    throw Object.assign(new Error("dry-run"), { relatorio: { contagens: lido.contagens, bloqueios: lido.bloqueios, removidos: 0, auditoria: false } });
  }).catch((erro: unknown) => {
    if (erro && typeof erro === "object" && "relatorio" in erro) return (erro as { relatorio: RelatorioDeLimpeza }).relatorio;
    throw erro;
  });
}

export async function limparNoBanco(cliente: Client, atorUsuarioId: string, contexto: ContextoDaAuditoria): Promise<RelatorioDeLimpeza> {
  const execucao = randomUUID();
  return transacaoDoSeed(cliente, async () => {
    await validarAtor(cliente, atorUsuarioId);
    const antes = await contagensEBloqueios(cliente);
    if (!deveRegistrarAuditoria(antes.total) && antes.bloqueios.length === 0) {
      return { contagens: antes.contagens, bloqueios: antes.bloqueios, removidos: 0, auditoria: false };
    }
    const execucoes = await cliente.query<{ execucao: string }>(
      "select distinct execucao::text as execucao from eventos.seed_item where removido_em is null order by 1",
    );
    if (antes.bloqueios.some((b) => b.tipo === "notificacao")) {
      throw Object.assign(new Error("limpeza abortada: core.notificacao aponta para convocação do manifesto"), { code: "55000" });
    }
    // Sem tabela temporária: app_eventos_seed não recebe GRANT TEMP. O manifesto vivo é a própria lista.
    await cliente.query(APAGAR);
    await cliente.query(
      `insert into eventos.registro_acao (entidade, entidade_id, acao, origem, usuario_id, dados)
       values ('CONFIGURACAO', $1, $2, 'USUARIO', $3, $4::jsonb)`,
      [
        execucao,
        ACAO_LIMPO,
        atorUsuarioId,
        JSON.stringify(dadosDaLimpeza({ execucao, removidos: antes.contagens, execucoesRemovidas: execucoes.rows.map((linha) => linha.execucao), contexto })),
      ],
    );
    await cliente.query("update eventos.seed_item set removido_em = now() where removido_em is null");
    return { contagens: antes.contagens, bloqueios: [], removidos: antes.total, auditoria: true };
  });
}
