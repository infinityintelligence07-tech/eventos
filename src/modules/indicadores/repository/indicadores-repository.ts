import { and, asc, eq, isNull, sql } from "drizzle-orm";

import type { Executor } from "@/core/db/database";
import { polo } from "@/core/db/schema/core";
import { funcao, tipoEvento } from "@/core/db/schema/eventos";

import type { CampoDeReferenciaDaAgencia, PedidoDaAgencia } from "../domain/agencia";
import type { EventoDosIndicadores, PedidoDosIndicadores, StatusDaEscala } from "../domain/geral";
import { MINIMO_DE_EVENTOS_SEM_SERVIR, STATUS_QUE_CONTA_COMO_SERVIU, type PessoaSemServir, type StaffDosIndicadores } from "../domain/staff";

// Só leitura (docs/07 §7.4). As contas da Dashboard atravessam várias tabelas, então as consultas são SQL direto.
// Em todas: evento apagado ou cancelado fica de fora, e o dia do evento é o dia em São Paulo.

export type FiltroDeEventos = { de: string; ate: string; poloCodigo?: string | null; tipoSigla?: string | null };

export type OpcoesDosIndicadores = {
  polos: { codigo: string; nome: string }[];
  tipos: { sigla: string; nome: string }[];
  funcoes: { codigo: string; nome: string }[];
};

export type ConsultaIndicadores = {
  /** Eventos que começam em [de, ate), com vagas, pessoas na escala e custos do staff aprovados. */
  eventos(filtro: FiltroDeEventos): Promise<EventoDosIndicadores[]>;
  /** Pedidos à agência (voo e hospedagem) dos eventos do filtro. */
  pedidos(filtro: FiltroDeEventos): Promise<PedidoDosIndicadores[]>;
  /**
   * Pedidos de voo e de hospedagem (fora os cancelados). Sem `intervalo`, dos eventos que terminam de `desde` em
   * diante (a turnê de Masterclass vale até a última palestra). Com `intervalo`, essa cláusula sai e entra o período
   * na mesma SELECT, pela data de referência: `dataInicio` é o início do evento em São Paulo; `dataSolicitacao` é o
   * dia do pedido (Custos e Voos, ainda não ligados). `de` inclusivo, `ate` exclusivo. Uma consulta só — os números
   * da tela saem destas linhas, sem agregado à parte.
   */
  pedidosDaAgencia(filtro: {
    desde: string;
    poloCodigo?: string | null;
    tipoSigla?: string | null;
    intervalo?: { de: string; ate: string; campo: CampoDeReferenciaDaAgencia } | null;
  }): Promise<PedidoDaAgencia[]>;
  /** Pessoas diferentes na escala dos eventos do filtro. */
  pessoasEscaladas(filtro: FiltroDeEventos): Promise<number>;
  /** Staff ativo com os apontamentos do período. `de` nulo = desde o começo; `ate` é exclusivo. */
  staff(periodo: { de: string | null; ate: string }, agora: Date): Promise<StaffDosIndicadores[]>;
  /**
   * Uma consulta só, no mesmo `Promise.all` da dash. Devolve só quem está na sequência (id, nome, quantidade e data),
   * com o total do recorte em `count(*) over ()` (a janela vale antes do `limit`). `limite` nulo = lista inteira
   * (`semServir=todos`); com número, é o teto. Polo e função da URL entram aqui.
   */
  sequenciaSemServir(filtro: { agora: Date; poloCodigo: string | null; funcaoCodigo: string | null; limite: number | null }): Promise<{ pessoas: PessoaSemServir[]; total: number }>;
  opcoes(): Promise<OpcoesDosIndicadores>;
};

const DIA_DO_EVENTO = sql`(e.inicio at time zone 'America/Sao_Paulo')::date`;
/** Convocação que ocupa vaga (preenchidas, pessoas na escala, desmarcou). Não é o critério de "serviu". */
const OCUPA_VAGA = sql`('SUGERIDA', 'CONVIDADA', 'ACEITA')`;

/** Coluna do período. O nome vem do código (a URL não escolhe), para não interpolar identificador. */
function expressaoDaReferencia(campo: CampoDeReferenciaDaAgencia) {
  switch (campo) {
    case "dataInicio":
      return sql`(e.inicio at time zone 'America/Sao_Paulo')::date`;
    case "dataSolicitacao":
      return sql`ps.data_solicitacao`;
    default: {
      const desconhecido: never = campo;
      throw new Error(`campo de referência desconhecido: ${String(desconhecido)}`);
    }
  }
}

function eventosDoFiltro({ de, ate, poloCodigo, tipoSigla }: FiltroDeEventos) {
  return sql`
    e.deleted_at is null
    and e.status <> 'CANCELADO'
    and ${DIA_DO_EVENTO} >= ${de}::date
    and ${DIA_DO_EVENTO} < ${ate}::date
    and (${poloCodigo ?? null}::text is null or p.codigo = ${poloCodigo ?? null})
    and (${tipoSigla ?? null}::text is null or t.sigla = ${tipoSigla ?? null})`;
}

const DE_EVENTO = sql`
  from eventos.evento e
  left join core.polo p on p.id = e.polo_id
  left join eventos.tipo_evento t on t.id = e.tipo_evento_id`;

export function criarConsultaIndicadores(executor: Executor): ConsultaIndicadores {
  return {
    async eventos(filtro) {
      const resultado = await executor.execute<{
        id: string;
        codigo: string | null;
        nome: string;
        data_inicio: string;
        data_fim: string;
        polo_codigo: string | null;
        polo_nome: string | null;
        tipo_sigla: string | null;
        status_escala: string;
        vagas: number;
        preenchidas: number;
        pessoas: number;
        custos_do_staff: number;
      }>(sql`
        select
          e.id, e.codigo, e.nome,
          to_char(e.inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as data_inicio,
          to_char(e.fim at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as data_fim,
          p.codigo as polo_codigo, p.nome as polo_nome, t.sigla as tipo_sigla, e.status_escala,
          coalesce((select sum(s.quantidade_vagas) from eventos.escala s where s.evento_id = e.id and s.deleted_at is null), 0)::int as vagas,
          (select count(*) from eventos.convocacao c join eventos.escala s on s.id = c.escala_id
            where s.evento_id = e.id and s.deleted_at is null and c.status in ${OCUPA_VAGA})::int as preenchidas,
          (select count(distinct c.pessoa_id) from eventos.convocacao c join eventos.escala s on s.id = c.escala_id
            where s.evento_id = e.id and s.deleted_at is null and c.status in ${OCUPA_VAGA})::int as pessoas,
          coalesce((select sum(sc.total_centavos) from eventos.solicitacao_custo sc
            where sc.evento_id = e.id and sc.status_auditoria = 'APROVADO'), 0)::int as custos_do_staff
        ${DE_EVENTO}
        where ${eventosDoFiltro(filtro)}
        order by e.inicio, e.codigo`);
      return resultado.rows.map((linha) => ({
        id: linha.id,
        codigo: linha.codigo,
        nome: linha.nome,
        dataInicio: linha.data_inicio,
        dataFim: linha.data_fim,
        poloCodigo: linha.polo_codigo,
        poloNome: linha.polo_nome,
        tipoSigla: linha.tipo_sigla,
        // status_escala tem CHECK no banco com esses valores.
        statusEscala: linha.status_escala as StatusDaEscala,
        vagas: linha.vagas,
        preenchidas: linha.preenchidas,
        pessoas: linha.pessoas,
        custosDoStaffCentavos: linha.custos_do_staff,
      }));
    },

    async pedidos(filtro) {
      const resultado = await executor.execute<{ evento_id: string; tipo: string; situacao: string; valor_centavos: number | null; data_solicitacao: string }>(sql`
        select ps.evento_id, ps.tipo, ps.situacao, ps.valor_centavos, to_char(ps.data_solicitacao, 'YYYY-MM-DD') as data_solicitacao
        from eventos.pedido_sdc ps
        where ps.evento_id in (select e.id ${DE_EVENTO} where ${eventosDoFiltro(filtro)})`);
      // tipo e situacao têm CHECK no banco com esses valores.
      return resultado.rows.map((linha) => ({
        eventoId: linha.evento_id,
        tipo: linha.tipo as PedidoDosIndicadores["tipo"],
        situacao: linha.situacao as PedidoDosIndicadores["situacao"],
        valorCentavos: linha.valor_centavos,
        dataSolicitacao: linha.data_solicitacao,
      }));
    },

    async pedidosDaAgencia({ desde, poloCodigo, tipoSigla, intervalo }) {
      // Sem período, a cláusula é a de antes (fim do evento >= desde). Com período, ela é substituída — não somada.
      const recorteDeData = intervalo
        ? sql`${expressaoDaReferencia(intervalo.campo)} >= ${intervalo.de}::date and ${expressaoDaReferencia(intervalo.campo)} < ${intervalo.ate}::date`
        : sql`(coalesce(volta.fim, e.fim) at time zone 'America/Sao_Paulo')::date >= ${desde}::date`;
      const resultado = await executor.execute<{
        id: string;
        referencia: string;
        tipo: string;
        situacao: string;
        andamento: string | null;
        andamento_motivo: string | null;
        data_solicitacao: string;
        pessoa_id: string | null;
        pessoa_nome: string | null;
        hospedes: string[];
        tem_ida: boolean;
        tem_volta: boolean;
        rota: string | null;
        evento_id: string;
        codigo: string | null;
        nome: string;
        data_inicio: string;
        data_fim: string;
      }>(sql`
        select ps.id, ps.referencia, ps.tipo, ps.situacao, ps.andamento, ps.andamento_motivo,
               to_char(ps.data_solicitacao, 'YYYY-MM-DD') as data_solicitacao,
               ps.pessoa_id, coalesce(nullif(trim(pe.nome_social), ''), pe.nome_completo) as pessoa_nome,
               coalesce((select array_agg(distinct o.pessoa_id::text)
                           from eventos.hospedagem h
                           join eventos.quarto q on q.hospedagem_id = h.id
                           join eventos.quarto_ocupante o on o.quarto_id = q.id
                          where h.pedido_id = ps.id), '{}') as hospedes,
               exists (select 1 from eventos.trecho_voo tv where tv.pedido_id = ps.id and tv.sentido = 'IDA') as tem_ida,
               exists (select 1 from eventos.trecho_voo tv where tv.pedido_id = ps.id and tv.sentido = 'VOLTA') as tem_volta,
               (select coalesce(tv.origem_cidade, tv.origem_iata, '—') || ' → ' || coalesce(tv.destino_cidade, tv.destino_iata, '—')
                  from eventos.trecho_voo tv where tv.pedido_id = ps.id order by (tv.sentido = 'IDA') desc limit 1) as rota,
               e.id as evento_id, e.codigo, e.nome,
               to_char(e.inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as data_inicio,
               to_char(e.fim at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as data_fim
          from eventos.pedido_sdc ps
          join eventos.evento e on e.id = ps.evento_id
          left join eventos.evento volta on volta.id = ps.evento_volta_id
          left join core.polo p on p.id = e.polo_id
          left join eventos.tipo_evento t on t.id = e.tipo_evento_id
          left join core.pessoa pe on pe.id = ps.pessoa_id
         where e.deleted_at is null and e.status <> 'CANCELADO' and ps.situacao <> 'CANCELADO'
           and ${recorteDeData}
           and (${poloCodigo ?? null}::text is null or p.codigo = ${poloCodigo ?? null})
           and (${tipoSigla ?? null}::text is null or t.sigla = ${tipoSigla ?? null})
         order by ps.data_solicitacao, ps.referencia`);
      return resultado.rows.map((linha) => ({
        id: linha.id,
        referencia: linha.referencia,
        // tipo, situacao e andamento têm CHECK no banco; o cancelado ficou de fora na consulta.
        tipo: linha.tipo as PedidoDaAgencia["tipo"],
        situacao: linha.situacao as PedidoDaAgencia["situacao"],
        andamento: linha.andamento as PedidoDaAgencia["andamento"],
        andamentoMotivo: linha.andamento_motivo,
        dataSolicitacao: linha.data_solicitacao,
        pessoaId: linha.pessoa_id,
        pessoaNome: linha.pessoa_nome,
        hospedes: linha.hospedes,
        trajeto: linha.tem_ida && linha.tem_volta ? "IDA_E_VOLTA" : linha.tem_ida ? "IDA" : linha.tem_volta ? "VOLTA" : null,
        rota: linha.rota,
        evento: { id: linha.evento_id, codigo: linha.codigo, nome: linha.nome, dataInicio: linha.data_inicio, dataFim: linha.data_fim },
      }));
    },

    async pessoasEscaladas(filtro) {
      const resultado = await executor.execute<{ pessoas: number }>(sql`
        select count(distinct c.pessoa_id)::int as pessoas
        from eventos.convocacao c
        join eventos.escala s on s.id = c.escala_id and s.deleted_at is null
        where c.status in ${OCUPA_VAGA}
          and s.evento_id in (select e.id ${DE_EVENTO} where ${eventosDoFiltro(filtro)})`);
      return resultado.rows[0]?.pessoas ?? 0;
    },

    async staff({ de, ate }, agora) {
      const instante = agora.toISOString();
      const resultado = await executor.execute<{
        pessoa_id: string;
        nome: string;
        polo_codigo: string | null;
        polo_nome: string | null;
        funcoes: { codigo: string; nome: string }[];
        serviu: number;
        convocacoes: number;
        desmarcou: number;
        enquetes_recebidas: number;
        enquetes_respondidas: number;
        ultimo_codigo: string | null;
        ultimo_nome: string | null;
        ultimo_dia: string | null;
      }>(sql`
        with eventos_do_periodo as (
          select e.id, e.inicio, e.codigo, e.nome
          from eventos.evento e
          where e.deleted_at is null and e.status <> 'CANCELADO'
            and (${de}::date is null or ${DIA_DO_EVENTO} >= ${de}::date)
            and ${DIA_DO_EVENTO} < ${ate}::date
        ),
        -- Uma linha por pessoa e evento: a pessoa pode ter mais de uma função (e mais de uma convocação) no evento.
        por_evento as (
          select c.pessoa_id, ev.id as evento_id, ev.inicio, ev.codigo, ev.nome,
                 bool_or(c.status in ${OCUPA_VAGA}) as na_escala,
                 bool_or(c.status = ${STATUS_QUE_CONTA_COMO_SERVIU}) as serviu_no_evento,
                 bool_or(c.status in ('RECUSADA', 'CANCELADA')) as saiu
          from eventos.convocacao c
          join eventos.escala s on s.id = c.escala_id and s.deleted_at is null
          join eventos_do_periodo ev on ev.id = s.evento_id
          group by c.pessoa_id, ev.id, ev.inicio, ev.codigo, ev.nome
        ),
        contas as (
          select pessoa_id,
                 count(*) filter (where serviu_no_evento and inicio <= ${instante}::timestamptz)::int as serviu,
                 count(*)::int as convocacoes,
                 count(*) filter (where saiu and not na_escala)::int as desmarcou
          from por_evento
          group by pessoa_id
        ),
        enquetes_do_periodo as (
          select q.id, q.fecha_em
          from eventos.enquete q
          where (${de}::date is null or (q.criado_em at time zone 'America/Sao_Paulo')::date >= ${de}::date)
            and (q.criado_em at time zone 'America/Sao_Paulo')::date < ${ate}::date
        ),
        respostas as (
          select d.pessoa_id, count(distinct d.enquete_id)::int as respondidas
          from eventos.disponibilidade d
          join enquetes_do_periodo q on q.id = d.enquete_id
          group by d.pessoa_id
        )
        select
          pes.id as pessoa_id,
          coalesce(nullif(trim(pes.nome_social), ''), pes.nome_completo) as nome,
          polo_da_pessoa.codigo as polo_codigo,
          polo_da_pessoa.nome as polo_nome,
          coalesce((
            select json_agg(json_build_object('codigo', f.codigo, 'nome', f.nome))
            from eventos.pessoa_funcao pf
            join eventos.funcao f on f.id = pf.funcao_id and f.cargo_do_evento = false
            where pf.pessoa_id = pes.id
          ), '[]'::json) as funcoes,
          coalesce(contas.serviu, 0) as serviu,
          coalesce(contas.convocacoes, 0) as convocacoes,
          coalesce(contas.desmarcou, 0) as desmarcou,
          greatest(
            (select count(*) from enquetes_do_periodo q where q.fecha_em >= pe.criado_em)::int,
            coalesce(respostas.respondidas, 0)
          ) as enquetes_recebidas,
          coalesce(respostas.respondidas, 0) as enquetes_respondidas,
          ultimo.codigo as ultimo_codigo,
          ultimo.nome as ultimo_nome,
          to_char(ultimo.inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as ultimo_dia
        from eventos.pessoa_evento pe
        join core.pessoa pes on pes.id = pe.pessoa_id and pes.deleted_at is null and pes.ativo = true
        left join contas on contas.pessoa_id = pes.id
        left join respostas on respostas.pessoa_id = pes.id
        -- Polo do staff: o do cadastro dele; sem isso, o do vínculo ativo mais recente no GH (como na tela Pessoas).
        left join lateral (
          select po.codigo, po.nome
          from core.polo po
          where po.id = coalesce(
            pe.polo_id,
            (select v.polo_id from core.vinculo v
              where v.pessoa_id = pes.id and v.status = 'ATIVO' and v.deleted_at is null
              order by v.data_inicio desc limit 1)
          )
        ) polo_da_pessoa on true
        left join lateral (
          select pv.codigo, pv.nome, pv.inicio
          from por_evento pv
          where pv.pessoa_id = pes.id and pv.serviu_no_evento and pv.inicio <= ${instante}::timestamptz
          order by pv.inicio desc
          limit 1
        ) ultimo on true
        order by 2`);
      return resultado.rows.map((linha) => ({
        pessoaId: linha.pessoa_id,
        nome: linha.nome,
        poloCodigo: linha.polo_codigo,
        poloNome: linha.polo_nome,
        funcoes: linha.funcoes,
        serviu: linha.serviu,
        convocacoes: linha.convocacoes,
        desmarcou: linha.desmarcou,
        enquetesRecebidas: linha.enquetes_recebidas,
        enquetesRespondidas: linha.enquetes_respondidas,
        ultimoEvento: linha.ultimo_nome !== null && linha.ultimo_dia !== null ? { codigo: linha.ultimo_codigo, nome: linha.ultimo_nome, dataInicio: linha.ultimo_dia } : null,
      }));
    },

    async sequenciaSemServir({ agora, poloCodigo, funcaoCodigo, limite }) {
      const instante = agora.toISOString();
      const polo = poloCodigo ?? null;
      const funcaoCodigoFiltro = funcaoCodigo ?? null;
      const teto = limite === null ? sql`` : sql`limit ${limite}`;
      const resultado = await executor.execute<{
        pessoa_id: string;
        nome: string;
        eventos_sem_servir: number;
        ultimo_servico: string | null;
        total: number;
      }>(sql`
        with vinculos as (
          select distinct on (v.pessoa_id) v.pessoa_id, v.polo_id
          from core.vinculo v
          where v.status = 'ATIVO' and v.deleted_at is null and v.polo_id is not null
          order by v.pessoa_id, v.data_inicio desc
        ),
        pessoas as (
          select pes.id as pessoa_id,
                 coalesce(nullif(trim(pes.nome_social), ''), pes.nome_completo) as nome,
                 coalesce(pe.polo_id, vinculos.polo_id) as polo_id
          from eventos.pessoa_evento pe
          join core.pessoa pes on pes.id = pe.pessoa_id and pes.deleted_at is null and pes.ativo = true
          left join vinculos on vinculos.pessoa_id = pes.id
        ),
        eventos_validos as (
          select e.id, e.polo_id, e.inicio
          from eventos.evento e
          where e.deleted_at is null
            and e.status <> 'CANCELADO'
            and e.polo_id is not null
            and e.inicio <= ${instante}::timestamptz
        ),
        serviu as (
          select distinct c.pessoa_id, s.evento_id
          from eventos.convocacao c
          join eventos.escala s on s.id = c.escala_id and s.deleted_at is null
          where c.status = ${STATUS_QUE_CONTA_COMO_SERVIU}
        ),
        eventos_da_pessoa as (
          select p.pessoa_id, p.nome, ev.id as evento_id, ev.inicio, (sv.evento_id is not null) as serviu
          from pessoas p
          join eventos_validos ev on ev.polo_id = p.polo_id
          left join serviu sv on sv.pessoa_id = p.pessoa_id and sv.evento_id = ev.id
          where p.polo_id is not null
        ),
        ultimo as (
          select distinct on (pessoa_id) pessoa_id, evento_id as ultimo_evento_id, inicio as ultimo_inicio
          from eventos_da_pessoa
          where serviu
          order by pessoa_id, inicio desc, evento_id desc
        ),
        contas as (
          select ep.pessoa_id, ep.nome,
                 count(*) filter (
                   where u.pessoa_id is null
                      or ep.inicio > u.ultimo_inicio
                      or (ep.inicio = u.ultimo_inicio and ep.evento_id > u.ultimo_evento_id)
                 )::int as eventos_sem_servir,
                 to_char(u.ultimo_inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as ultimo_servico
          from eventos_da_pessoa ep
          left join ultimo u on u.pessoa_id = ep.pessoa_id
          group by ep.pessoa_id, ep.nome, u.ultimo_inicio, u.ultimo_evento_id
        )
        select c.pessoa_id, c.nome, c.eventos_sem_servir, c.ultimo_servico, count(*) over ()::int as total
        from contas c
        join pessoas p on p.pessoa_id = c.pessoa_id
        join core.polo po on po.id = p.polo_id
        where c.eventos_sem_servir >= ${MINIMO_DE_EVENTOS_SEM_SERVIR}
          and (
            ${polo}::text is null
            or not exists (
              select 1 from core.polo candidato
              where candidato.codigo = ${polo} and candidato.ativo and candidato.deleted_at is null
            )
            or po.codigo = ${polo}
          )
          and (
            ${funcaoCodigoFiltro}::text is null
            or not exists (
              select 1 from eventos.funcao candidata
              where candidata.codigo = ${funcaoCodigoFiltro} and candidata.ativo and candidata.cargo_do_evento = false
            )
            or exists (
              select 1
              from eventos.pessoa_funcao pf
              join eventos.funcao f on f.id = pf.funcao_id
              where pf.pessoa_id = c.pessoa_id
                and f.codigo = ${funcaoCodigoFiltro}
                and f.ativo
                and f.cargo_do_evento = false
            )
          )
        order by c.eventos_sem_servir desc, c.ultimo_servico asc nulls first, c.nome, c.pessoa_id
        ${teto}`);
      const pessoas = resultado.rows.map((linha) => ({
        pessoaId: linha.pessoa_id,
        nome: linha.nome,
        eventosSemServir: linha.eventos_sem_servir,
        ultimoServico: linha.ultimo_servico,
      }));
      return { pessoas, total: resultado.rows[0]?.total ?? 0 };
    },

    async opcoes() {
      const [polos, tipos, funcoes] = await Promise.all([
        executor.select({ codigo: polo.codigo, nome: polo.nome }).from(polo).where(and(eq(polo.ativo, true), isNull(polo.deletedAt))).orderBy(asc(polo.nome)),
        executor.select({ sigla: tipoEvento.sigla, nome: tipoEvento.nome }).from(tipoEvento).where(eq(tipoEvento.ativo, true)).orderBy(asc(tipoEvento.nome)),
        // Funções que uma pessoa pode ter: sem os cargos do evento.
        executor.select({ codigo: funcao.codigo, nome: funcao.nome }).from(funcao).where(and(eq(funcao.ativo, true), eq(funcao.cargoDoEvento, false))),
      ]);
      return { polos, tipos, funcoes };
    },
  };
}
