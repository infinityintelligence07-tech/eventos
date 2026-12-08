import { and, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";

import { polo } from "@/core/db/schema/core";
import type { Executor } from "@/core/db/database";
import { predicadoEventoForaDoSeed } from "@/core/db/demo-seed-filtro";
import { configuracao, convocacao, escala, evento, local, tipoEvento, trilhaEscala } from "@/core/db/schema/eventos";

import type { StatusConvocacao } from "../domain/convite";
import type { EtapaRegistrada, EventoDoQuadro, TrilhaGravadaNoQuadro } from "../domain/quadro";
import { CHAVES_DE_PRAZO, type PrazosDasTrilhas, prazosConfigurados, type StatusDaTrilha, type TipoDaTrilha, TIPOS_DE_TRILHA, trilhaDoDeslocamento } from "../domain/trilha";

// Trilhas da escala no banco (docs/07 §4.9). Recebe o executor da transação do fluxo; quem escreve já travou o evento.

const ATIVAS: StatusConvocacao[] = ["SUGERIDA", "CONVIDADA", "ACEITA"];

const diaEmSaoPaulo = (coluna: typeof evento.inicio) => sql<string>`to_char(${coluna} at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')`;

export type TrilhaGravada = {
  id: string;
  tipo: TipoDaTrilha;
  status: StatusDaTrilha;
  enviadaEm: Date | null;
  aprovadaEm: Date | null;
};

export type MudancaDasTrilhas = {
  /** Quais trilhas mudam; sem a lista, as duas. */
  tipos?: readonly TipoDaTrilha[];
  status: StatusDaTrilha;
  instante: Date;
  /** Grava enviada_em/por. */
  enviadaPor?: string;
  /** Grava aprovada_em/por. */
  aprovadaPor?: string;
  /** Zera aprovada_em/por (reabertura). */
  limparAprovacao?: boolean;
};

export type EstadoDaTrilhaGravada = {
  /** Nulo: a trilha ainda não tem linha no banco. */
  id: string | null;
  tipo: TipoDaTrilha;
  status: StatusDaTrilha;
  enviadaEm: Date | null;
  enviadaPor: string | null;
  aprovadaEm: Date | null;
  aprovadaPor: string | null;
};

/** A trilha como as telas mostram: quem enviou, quem aprovou e, se voltou, o motivo. Nomes, não ids. */
export type DetalheDaTrilha = {
  tipo: TipoDaTrilha;
  status: StatusDaTrilha;
  enviadaEm: Date | null;
  enviadaPor: string | null;
  aprovadaEm: Date | null;
  aprovadaPor: string | null;
  /** Só com a trilha não aprovada: a última devolução. */
  devolucao: { em: Date; motivo: string | null; por: string | null } | null;
  /**
   * A trilha já foi aprovada e voltou para a montagem: a última reabertura, enquanto ela não é aprovada de novo. É o que
   * a tela marca como "alterada depois da aprovação" (docs/07 §4.14).
   */
  reabertura: { em: Date; motivo: string | null; por: string | null } | null;
};

/** Uma trilha esperando a líder, com o evento dela. */
export type TrilhaNaFila = {
  eventoId: string;
  codigo: string | null;
  nome: string;
  dataInicio: string;
  dataFim: string;
  cidade: string | null;
  tipo: TipoDaTrilha;
  enviadaEm: Date | null;
  enviadaPor: string | null;
};

/** Evento que ainda vai acontecer, com o que os prazos das trilhas precisam. */
export type EventoComTrilhas = {
  id: string;
  codigo: string | null;
  nome: string;
  dataInicio: string;
  semVoo: boolean;
  poloCodigo: string | null;
  trilhas: Record<TipoDaTrilha, StatusDaTrilha>;
};

/** Pessoas da escala por evento, trilha e função (convocação principal ativa). `tipo` nulo: sem deslocamento informado. */
export type PessoasDaFuncao = {
  eventoId: string;
  tipo: TipoDaTrilha | null;
  /** Nulo quando a convocação não tem função (linha antiga por cargo). */
  codigo: string | null;
  funcao: string;
  pessoas: number;
  /** Destas, quantas estão marcadas com Hotel. */
  hotel: number;
};

// Quem fez aparece pelo nome: o da pessoa ligada ao usuário; sem pessoa, o nome de usuário; por último, o e-mail.
const nomeDoUsuario = (id: SQL) => sql`(select coalesce(
    (select coalesce(nullif(trim(p.nome_social), ''), p.nome_completo) from core.pessoa p
      where p.usuario_id = u.id and p.deleted_at is null order by p.ativo desc limit 1),
    nullif(trim(u.nome_usuario), ''),
    u.email)
  from core.usuario u where u.id = ${id})`;

const data = (valor: string | Date | null) => (valor === null ? null : new Date(valor));

export type EventoDasTrilhas = {
  id: string;
  codigo: string | null;
  nome: string;
  /** Status do evento no IAM Control (PLANEJADO, CANCELADO...). */
  status: string;
  /** AAAA-MM-DD no fuso de São Paulo. */
  dataInicio: string;
  semVoo: boolean;
  poloCodigo: string | null;
  masterclass: boolean;
  /** A escala do evento está aprovada (ou já comunicada). */
  escalaAprovada: boolean;
  /** Cidade do local do evento ("Porto Alegre (RS)"), para sugerir o destino do voo. Nulo sem local. */
  cidade: string | null;
  /** AAAA-MM-DD no fuso de São Paulo. */
  dataFim: string;
};

/** Recorte do quadro e do histórico das trilhas. `de`: o evento termina deste dia em diante. */
export type FiltroDoQuadro = {
  de: string;
  poloCodigo?: string | null;
  tipoSigla?: string | null;
  /**
   * Não lê quem enviou nem o motivo da devolução. É como o worker lê (avisos do dia): o papel dele não enxerga
   * core.usuario nem o histórico.
   */
  semNomes?: boolean;
  /** Ignora eventos com linha viva no manifesto do seed, na mesma consulta. */
  semSemeados?: boolean;
};

/** `de` e `ate` (exclusivo) são dias em São Paulo: o dia em que a etapa foi feita. */
export type FiltroDasEtapas = { de: string; ate: string; poloCodigo?: string | null; tipoSigla?: string | null };

type LinhaDoQuadro = {
  vagas_sem_confirmar: number;
  comunicada: boolean;
  id: string;
  codigo: string | null;
  nome: string;
  data_inicio: string;
  data_fim: string;
  cidade: string | null;
  polo_codigo: string | null;
  tipo_sigla: string | null;
  sem_voo: boolean;
  sem_hospedagem: boolean;
  vagas: number;
  preenchidas: number;
  de_aviao: number;
  de_outro_jeito: number;
  sem_classificacao: number;
  voos_faltando: number;
  voos_emitidos: number;
  hotel_precisam: number;
  hotel_com_reserva: number;
  pedidos_abertos: number;
  cv_status: string | null;
  cv_enviada_em: string | null;
  cv_enviada_por: string | null;
  cv_devolvida_em: string | null;
  cv_motivo: string | null;
  sv_status: string | null;
  sv_enviada_em: string | null;
  sv_enviada_por: string | null;
  sv_devolvida_em: string | null;
  sv_motivo: string | null;
};

const trilhaDaLinha = (status: string | null, enviadaEm: string | null, enviadaPor: string | null, devolvidaEm: string | null, motivo: string | null): TrilhaGravadaNoQuadro => ({
  // status tem CHECK no banco; sem linha, a trilha está em montagem.
  status: (status ?? "EM_MONTAGEM") as StatusDaTrilha,
  enviadaEm,
  enviadaPor,
  devolucao: devolvidaEm ? { em: devolvidaEm, motivo } : null,
});

/** Pessoas da escala do evento por trilha, pela convocação principal. `semClassificacao`: sem deslocamento informado. */
export type PessoasPorTrilha = Record<TipoDaTrilha, number> & { semClassificacao: number };

// tipo e status têm CHECK no banco com esses valores.
const comoTrilha = (linha: { id: string; tipo: string; status: string; enviadaEm: Date | null; aprovadaEm: Date | null }): TrilhaGravada => ({
  ...linha,
  tipo: linha.tipo as TipoDaTrilha,
  status: linha.status as StatusDaTrilha,
});

const COLUNAS = { id: trilhaEscala.id, tipo: trilhaEscala.tipo, status: trilhaEscala.status, enviadaEm: trilhaEscala.enviadaEm, aprovadaEm: trilhaEscala.aprovadaEm };

export function criarRepositorioTrilhas(executor: Executor) {
  return {
    /** As trilhas gravadas do evento. Tipo que não vem na lista ainda não tem linha: está EM_MONTAGEM. */
    async doEvento(eventoId: string): Promise<TrilhaGravada[]> {
      const linhas = await executor.select(COLUNAS).from(trilhaEscala).where(eq(trilhaEscala.eventoId, eventoId));
      return linhas.map(comoTrilha);
    },

    /** As duas trilhas do evento, com EM_MONTAGEM em quem ainda não tem linha. */
    async estados(eventoId: string): Promise<EstadoDaTrilhaGravada[]> {
      const linhas = await executor
        .select({ ...COLUNAS, aprovadaPor: trilhaEscala.aprovadaPor, enviadaPor: trilhaEscala.enviadaPor })
        .from(trilhaEscala)
        .where(eq(trilhaEscala.eventoId, eventoId));
      return TIPOS_DE_TRILHA.map((tipo) => {
        const linha = linhas.find((gravada) => gravada.tipo === tipo);
        return linha
          ? { ...comoTrilha(linha), aprovadaPor: linha.aprovadaPor, enviadaPor: linha.enviadaPor }
          : { id: null, tipo, status: "EM_MONTAGEM", enviadaEm: null, enviadaPor: null, aprovadaEm: null, aprovadaPor: null };
      });
    },

    /**
     * Leva a mudança para as trilhas pedidas (as duas, sem `tipos`), criando as que faltam. Devolve cada trilha mudada
     * com o status que tinha antes. Chamado com o evento travado, na mesma transação da mudança de status da escala.
     */
    async mudar(eventoId: string, { tipos = TIPOS_DE_TRILHA, status, instante, enviadaPor, aprovadaPor, limparAprovacao }: MudancaDasTrilhas): Promise<{ id: string; tipo: TipoDaTrilha; statusAnterior: StatusDaTrilha }[]> {
      const existentes = (await executor.select(COLUNAS).from(trilhaEscala).where(eq(trilhaEscala.eventoId, eventoId)).for("update")).map(comoTrilha).filter((trilha) => tipos.includes(trilha.tipo));
      const faltam = tipos.filter((tipo) => !existentes.some((trilha) => trilha.tipo === tipo));
      const criadas = faltam.length
        ? (await executor.insert(trilhaEscala).values(faltam.map((tipo) => ({ eventoId, tipo, criadoEm: instante, atualizadoEm: instante }))).returning(COLUNAS)).map(comoTrilha)
        : [];

      await executor
        .update(trilhaEscala)
        .set({
          status,
          atualizadoEm: instante,
          ...(enviadaPor ? { enviadaPor, enviadaEm: instante } : {}),
          ...(aprovadaPor ? { aprovadaPor, aprovadaEm: instante } : {}),
          ...(limparAprovacao ? { aprovadaPor: null, aprovadaEm: null } : {}),
        })
        .where(and(eq(trilhaEscala.eventoId, eventoId), inArray(trilhaEscala.tipo, [...tipos])));

      return [...existentes, ...criadas]
        .map((trilha) => ({ id: trilha.id, tipo: trilha.tipo, statusAnterior: trilha.status }))
        .sort((a, b) => TIPOS_DE_TRILHA.indexOf(a.tipo) - TIPOS_DE_TRILHA.indexOf(b.tipo));
    },

    /** As trilhas gravadas do evento, com os nomes de quem enviou e aprovou e o motivo da última devolução. */
    async detalhes(eventoId: string): Promise<DetalheDaTrilha[]> {
      const resultado = await executor.execute<{
        tipo: string;
        status: string;
        enviada_em: string | null;
        enviada_por: string | null;
        aprovada_em: string | null;
        aprovada_por: string | null;
        devolvida_em: string | null;
        motivo: string | null;
        devolvida_por: string | null;
        reaberta_em: string | null;
        reaberta_motivo: string | null;
        reaberta_por: string | null;
      }>(sql`
        select t.tipo, t.status, t.enviada_em, ${nomeDoUsuario(sql`t.enviada_por`)} as enviada_por,
               t.aprovada_em, ${nomeDoUsuario(sql`t.aprovada_por`)} as aprovada_por,
               dev.criado_em as devolvida_em, dev.comentario as motivo, ${nomeDoUsuario(sql`dev.usuario_id`)} as devolvida_por,
               rea.criado_em as reaberta_em, rea.comentario as reaberta_motivo, ${nomeDoUsuario(sql`rea.usuario_id`)} as reaberta_por
          from eventos.trilha_escala t
          left join lateral (
            select r.criado_em, r.comentario, r.usuario_id from eventos.registro_acao r
             where r.entidade = 'TRILHA_ESCALA' and r.entidade_id = t.id and r.acao = 'DEVOLVIDA'
             order by r.criado_em desc limit 1
          ) dev on t.status = 'DEVOLVIDA'
          left join lateral (
            select r.criado_em, r.comentario, r.usuario_id from eventos.registro_acao r
             where r.entidade = 'TRILHA_ESCALA' and r.entidade_id = t.id and r.acao = 'REABERTA'
             order by r.criado_em desc limit 1
          ) rea on t.status <> 'APROVADA'
         where t.evento_id = ${eventoId}`);
      return resultado.rows.map((linha) => ({
        tipo: linha.tipo as TipoDaTrilha,
        status: linha.status as StatusDaTrilha,
        enviadaEm: data(linha.enviada_em),
        enviadaPor: linha.enviada_por,
        aprovadaEm: data(linha.aprovada_em),
        aprovadaPor: linha.aprovada_por,
        devolucao: linha.devolvida_em ? { em: new Date(linha.devolvida_em), motivo: linha.motivo, por: linha.devolvida_por } : null,
        reabertura: linha.reaberta_em ? { em: new Date(linha.reaberta_em), motivo: linha.reaberta_motivo, por: linha.reaberta_por } : null,
      }));
    },

    /** Trilhas que esperam a líder, de eventos que ainda não terminaram nem foram cancelados. */
    async naFila(): Promise<TrilhaNaFila[]> {
      const resultado = await executor.execute<{
        evento_id: string;
        codigo: string | null;
        nome: string;
        data_inicio: string;
        data_fim: string;
        cidade: string | null;
        tipo: string;
        enviada_em: string | null;
        enviada_por: string | null;
      }>(sql`
        select ev.id as evento_id, ev.codigo, ev.nome,
               to_char(ev.inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as data_inicio,
               to_char(ev.fim at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as data_fim,
               case when lo.cidade is null then null else lo.cidade || ' (' || lo.uf || ')' end as cidade,
               t.tipo, t.enviada_em, ${nomeDoUsuario(sql`t.enviada_por`)} as enviada_por
          from eventos.trilha_escala t
          join eventos.evento ev on ev.id = t.evento_id and ev.deleted_at is null and ev.status not in ('CANCELADO', 'CONCLUIDO')
          left join eventos.tipo_evento te on te.id = ev.tipo_evento_id
          left join eventos.local lo on lo.id = ev.local_id
         where t.status = 'AGUARDANDO_APROVACAO' and te.sigla is distinct from 'MC'
         order by ev.inicio, t.tipo`);
      return resultado.rows.map((linha) => ({
        eventoId: linha.evento_id,
        codigo: linha.codigo,
        nome: linha.nome,
        dataInicio: linha.data_inicio,
        dataFim: linha.data_fim,
        cidade: linha.cidade,
        tipo: linha.tipo as TipoDaTrilha,
        enviadaEm: data(linha.enviada_em),
        enviadaPor: linha.enviada_por,
      }));
    },

    /** Eventos (fora Masterclass) que começam entre `de` e `ate`, com o status das duas trilhas. */
    async eventosDoPeriodo({ de, ate }: { de: string; ate: string }): Promise<EventoComTrilhas[]> {
      const resultado = await executor.execute<{
        id: string;
        codigo: string | null;
        nome: string;
        data_inicio: string;
        sem_voo: boolean;
        polo_codigo: string | null;
        com_voo: string | null;
        sem_voo_status: string | null;
      }>(sql`
        select ev.id, ev.codigo, ev.nome, to_char(ev.inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as data_inicio,
               ev.sem_voo, po.codigo as polo_codigo, cv.status as com_voo, sv.status as sem_voo_status
          from eventos.evento ev
          left join eventos.tipo_evento te on te.id = ev.tipo_evento_id
          left join core.polo po on po.id = ev.polo_id
          left join eventos.trilha_escala cv on cv.evento_id = ev.id and cv.tipo = 'COM_VOO'
          left join eventos.trilha_escala sv on sv.evento_id = ev.id and sv.tipo = 'SEM_VOO'
         where ev.deleted_at is null and ev.status not in ('CANCELADO', 'CONCLUIDO') and ev.codigo is not null
           and te.sigla is distinct from 'MC'
           and (ev.inicio at time zone 'America/Sao_Paulo')::date between ${de}::date and ${ate}::date
         order by ev.inicio`);
      return resultado.rows.map((linha) => ({
        id: linha.id,
        codigo: linha.codigo,
        nome: linha.nome,
        dataInicio: linha.data_inicio,
        semVoo: linha.sem_voo,
        poloCodigo: linha.polo_codigo,
        trilhas: { COM_VOO: (linha.com_voo ?? "EM_MONTAGEM") as StatusDaTrilha, SEM_VOO: (linha.sem_voo_status ?? "EM_MONTAGEM") as StatusDaTrilha },
      }));
    },

    /**
     * O quadro das trilhas (docs/07 §4.12): os eventos que ainda não terminaram (fora Masterclass, cancelados e
     * concluídos), com as duas trilhas, as pessoas de cada uma e o que a logística já tem. Uma consulta só, para o
     * Painel de controle e o Dashboard lerem os mesmos números.
     */
    async quadro({ de, poloCodigo, tipoSigla, semNomes = false, semSemeados = false }: FiltroDoQuadro): Promise<EventoDoQuadro[]> {
      const dia = (coluna: SQL) => sql`to_char(${coluna} at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')`;
      const quem = (id: SQL) => (semNomes ? sql`null::text` : nomeDoUsuario(id));
      const devolucao = (trilha: SQL) =>
        semNomes
          ? sql`left join lateral (select null::timestamptz as criado_em, null::text as comentario) d${trilha} on true`
          : sql`
          left join lateral (
            select r.criado_em, r.comentario from eventos.registro_acao r
             where r.entidade = 'TRILHA_ESCALA' and r.entidade_id = ${trilha}.id and r.acao = 'DEVOLVIDA'
             order by r.criado_em desc limit 1
          ) d${trilha} on ${trilha}.status = 'DEVOLVIDA'`;
      const cv = sql.raw("cv");
      const sv = sql.raw("sv");
      const resultado = await executor.execute<LinhaDoQuadro>(sql`
        select ev.id, ev.codigo, ev.nome, ${dia(sql`ev.inicio`)} as data_inicio, ${dia(sql`ev.fim`)} as data_fim,
               case when lo.cidade is null then null else lo.cidade || ' (' || lo.uf || ')' end as cidade,
               po.codigo as polo_codigo, te.sigla as tipo_sigla, ev.sem_voo, ev.sem_hospedagem,
               coalesce((select sum(es.quantidade_vagas) from eventos.escala es where es.evento_id = ev.id and es.deleted_at is null), 0)::int as vagas,
               (select count(*) from eventos.escala es where es.evento_id = ev.id and es.deleted_at is null and es.confirmada_em is null)::int as vagas_sem_confirmar,
               ev.status_escala = 'COMUNICADA' as comunicada,
               (select count(*) from eventos.convocacao c join eventos.escala es on es.id = c.escala_id and es.deleted_at is null
                 where es.evento_id = ev.id and c.status in ('SUGERIDA', 'CONVIDADA', 'ACEITA'))::int as preenchidas,
               pe.de_aviao, pe.de_outro_jeito, pe.sem_classificacao, pe.voos_faltando, pe.voos_emitidos,
               ho.precisam as hotel_precisam, ho.com_reserva as hotel_com_reserva,
               (select count(*) from eventos.pedido_sdc p where p.evento_id = ev.id and p.situacao in ('PEDIDO', 'ALTERADO'))::int as pedidos_abertos,
               cv.status as cv_status, ${dia(sql`cv.enviada_em`)} as cv_enviada_em, ${quem(sql`cv.enviada_por`)} as cv_enviada_por,
               ${dia(sql`dcv.criado_em`)} as cv_devolvida_em, dcv.comentario as cv_motivo,
               sv.status as sv_status, ${dia(sql`sv.enviada_em`)} as sv_enviada_em, ${quem(sql`sv.enviada_por`)} as sv_enviada_por,
               ${dia(sql`dsv.criado_em`)} as sv_devolvida_em, dsv.comentario as sv_motivo
          from eventos.evento ev
          left join eventos.tipo_evento te on te.id = ev.tipo_evento_id
          left join core.polo po on po.id = ev.polo_id
          left join eventos.local lo on lo.id = ev.local_id
          left join eventos.trilha_escala cv on cv.evento_id = ev.id and cv.tipo = 'COM_VOO'
          left join eventos.trilha_escala sv on sv.evento_id = ev.id and sv.tipo = 'SEM_VOO'
          ${devolucao(cv)}
          ${devolucao(sv)}
          -- Cada pessoa uma vez, pela convocação principal (é ela que carrega o deslocamento).
          left join lateral (
            select count(*) filter (where x.deslocamento = 'VOO')::int as de_aviao,
                   count(*) filter (where x.deslocamento is not null and x.deslocamento <> 'VOO')::int as de_outro_jeito,
                   count(*) filter (where x.deslocamento is null)::int as sem_classificacao,
                   count(*) filter (where x.deslocamento = 'VOO' and x.pedidos = 0 and not x.previsto)::int as voos_faltando,
                   count(*) filter (where x.deslocamento = 'VOO' and x.pedidos > 0 and x.pedidos = x.emitidos)::int as voos_emitidos
              from (
                select distinct on (c.pessoa_id) c.pessoa_id, c.deslocamento,
                       (select count(*) from eventos.pedido_sdc p
                         where p.evento_id = ev.id and p.pessoa_id = c.pessoa_id and p.tipo = 'VOO' and p.situacao <> 'CANCELADO') as pedidos,
                       (select count(*) from eventos.pedido_sdc p
                         where p.evento_id = ev.id and p.pessoa_id = c.pessoa_id and p.tipo = 'VOO' and p.situacao = 'EMITIDO') as emitidos,
                       exists (select 1 from eventos.voo_previsto v where v.evento_id = ev.id and v.pessoa_id = c.pessoa_id) as previsto
                  from eventos.convocacao c
                  join eventos.escala es on es.id = c.escala_id and es.deleted_at is null
                 where es.evento_id = ev.id and c.principal and c.status in ('SUGERIDA', 'CONVIDADA', 'ACEITA')
                 order by c.pessoa_id
              ) x
          ) pe on true
          -- Quem precisa de hotel (marcado na escala, no pedido de voo ou acrescentado na Hospedagem) e quem já tem reserva.
          left join lateral (
            select count(*)::int as precisam,
                   count(*) filter (where exists (
                     select 1 from eventos.quarto_ocupante o
                       join eventos.quarto q on q.id = o.quarto_id
                       join eventos.hospedagem h on h.id = q.hospedagem_id
                       join eventos.pedido_sdc p on p.id = h.pedido_id
                      where o.evento_id = ev.id and o.pessoa_id = pr.pessoa_id and p.situacao = 'EMITIDO'))::int as com_reserva
              from (
                select c.pessoa_id from eventos.convocacao c join eventos.escala es on es.id = c.escala_id and es.deleted_at is null
                 where es.evento_id = ev.id and c.principal and c.precisa_hotel and c.status in ('SUGERIDA', 'CONVIDADA', 'ACEITA')
                union
                select v.pessoa_id from eventos.pedido_sdc v where v.evento_id = ev.id and v.tipo = 'VOO' and v.situacao <> 'CANCELADO' and v.precisa_hotel
                union
                select hp.pessoa_id from eventos.hospedagem_pessoa hp where hp.evento_id = ev.id
              ) pr
          ) ho on true
         where ev.deleted_at is null and ev.status not in ('CANCELADO', 'CONCLUIDO')
           and te.sigla is distinct from 'MC'
           and (ev.fim at time zone 'America/Sao_Paulo')::date >= ${de}::date
           and (${poloCodigo ?? null}::text is null or po.codigo = ${poloCodigo ?? null})
           and (${tipoSigla ?? null}::text is null or te.sigla = ${tipoSigla ?? null})
           and (${semSemeados ? predicadoEventoForaDoSeed(sql`ev.id`) : sql`true`})
         order by ev.inicio, ev.codigo, ev.id`);
      return resultado.rows.map((linha) => ({
        id: linha.id,
        codigo: linha.codigo,
        nome: linha.nome,
        dataInicio: linha.data_inicio,
        dataFim: linha.data_fim,
        cidade: linha.cidade,
        poloCodigo: linha.polo_codigo,
        tipoSigla: linha.tipo_sigla,
        semVoo: linha.sem_voo,
        semHospedagem: linha.sem_hospedagem,
        vagas: linha.vagas,
        vagasSemConfirmar: linha.vagas_sem_confirmar,
        comunicada: linha.comunicada,
        preenchidas: linha.preenchidas,
        pessoas: { COM_VOO: linha.de_aviao, SEM_VOO: linha.de_outro_jeito, semClassificacao: linha.sem_classificacao },
        voosFaltando: linha.voos_faltando,
        voosEmitidos: linha.voos_emitidos,
        hotel: { precisam: linha.hotel_precisam, comReserva: linha.hotel_com_reserva },
        pedidosAbertos: linha.pedidos_abertos,
        trilhas: {
          COM_VOO: trilhaDaLinha(linha.cv_status, linha.cv_enviada_em, linha.cv_enviada_por, linha.cv_devolvida_em, linha.cv_motivo),
          SEM_VOO: trilhaDaLinha(linha.sv_status, linha.sv_enviada_em, linha.sv_enviada_por, linha.sv_devolvida_em, linha.sv_motivo),
        },
      }));
    },

    /**
     * O histórico das trilhas: cada envio, aprovação e devolução feita no período, com o prazo que valia no dia.
     * Evento cancelado ou apagado fica de fora.
     */
    async etapasFeitas({ de, ate, poloCodigo, tipoSigla }: FiltroDasEtapas): Promise<EtapaRegistrada[]> {
      const resultado = await executor.execute<{
        trilha_id: string;
        tipo: string;
        status_atual: string;
        acao: string;
        dia: string;
        prazo: string | null;
        no_prazo: boolean | null;
        dias_de_atraso: number | null;
        por: string | null;
        motivo: string | null;
        evento_id: string;
        codigo: string | null;
        nome: string;
        data_inicio: string;
        data_fim: string;
        cidade: string | null;
      }>(sql`
        select t.id as trilha_id, t.tipo, t.status as status_atual, r.acao,
               to_char(r.criado_em at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as dia,
               r.dados->>'prazo' as prazo, (r.dados->>'noPrazo')::boolean as no_prazo, (r.dados->>'diasDeAtraso')::int as dias_de_atraso,
               ${nomeDoUsuario(sql`r.usuario_id`)} as por, r.comentario as motivo,
               ev.id as evento_id, ev.codigo, ev.nome,
               to_char(ev.inicio at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as data_inicio,
               to_char(ev.fim at time zone 'America/Sao_Paulo', 'YYYY-MM-DD') as data_fim,
               case when lo.cidade is null then null else lo.cidade || ' (' || lo.uf || ')' end as cidade
          from eventos.registro_acao r
          join eventos.trilha_escala t on t.id = r.entidade_id
          join eventos.evento ev on ev.id = t.evento_id and ev.deleted_at is null and ev.status <> 'CANCELADO'
          left join eventos.tipo_evento te on te.id = ev.tipo_evento_id
          left join core.polo po on po.id = ev.polo_id
          left join eventos.local lo on lo.id = ev.local_id
         where r.entidade = 'TRILHA_ESCALA' and r.acao in ('ENVIADA_APROVACAO', 'APROVADA', 'DEVOLVIDA')
           and (r.criado_em at time zone 'America/Sao_Paulo')::date >= ${de}::date
           and (r.criado_em at time zone 'America/Sao_Paulo')::date < ${ate}::date
           and (${poloCodigo ?? null}::text is null or po.codigo = ${poloCodigo ?? null})
           and (${tipoSigla ?? null}::text is null or te.sigla = ${tipoSigla ?? null})
         order by r.criado_em, t.id`);
      return resultado.rows.map((linha) => ({
        trilhaId: linha.trilha_id,
        // tipo, status e acao vêm de CHECK no banco e do filtro da consulta.
        tipo: linha.tipo as TipoDaTrilha,
        acao: linha.acao as EtapaRegistrada["acao"],
        dia: linha.dia,
        prazo: linha.prazo,
        noPrazo: linha.no_prazo,
        diasDeAtraso: linha.dias_de_atraso,
        statusAtual: linha.status_atual as StatusDaTrilha,
        por: linha.por,
        motivo: linha.acao === "DEVOLVIDA" ? linha.motivo : null,
        evento: { id: linha.evento_id, codigo: linha.codigo, nome: linha.nome, dataInicio: linha.data_inicio, dataFim: linha.data_fim, cidade: linha.cidade },
      }));
    },

    /** Quantas pessoas cada função tem em cada trilha, nos eventos pedidos. Cada pessoa conta uma vez, na função principal. */
    async pessoasPorFuncao(eventoIds: readonly string[]): Promise<PessoasDaFuncao[]> {
      if (eventoIds.length === 0) return [];
      // A ordem da tela é ordenarContagem, em memória. Esta consulta não ganha ida ao banco para ordenar.
      const resultado = await executor.execute<{ evento_id: string; deslocamento: string | null; codigo: string | null; funcao: string; pessoas: number; hotel: number }>(sql`
        select e.evento_id, c.deslocamento, f.codigo as codigo, coalesce(f.nome, 'Função sem nome') as funcao, count(distinct c.pessoa_id)::int as pessoas,
               count(distinct c.pessoa_id) filter (where c.precisa_hotel)::int as hotel
          from eventos.convocacao c
          join eventos.escala e on e.id = c.escala_id and e.deleted_at is null
          left join eventos.funcao f on f.id = e.funcao_id
         where e.evento_id in (${sql.join(eventoIds.map((id) => sql`${id}::uuid`), sql`, `)}) and c.principal and c.status in ('SUGERIDA', 'CONVIDADA', 'ACEITA')
         group by e.evento_id, c.deslocamento, f.codigo, f.nome
         order by e.evento_id`);
      return resultado.rows.map((linha) => ({
        eventoId: linha.evento_id,
        tipo: trilhaDoDeslocamento(linha.deslocamento),
        codigo: linha.codigo,
        funcao: linha.funcao,
        pessoas: linha.pessoas,
        hotel: linha.hotel,
      }));
    },

    /** A última vez em que a data do evento mudou na sincronização (docs/07 §4.14): quando, de quando e para quando. */
    async ultimaMudancaDeData(eventoId: string): Promise<{ em: Date; de: { inicio: string; fim: string }; para: { inicio: string; fim: string } } | null> {
      const resultado = await executor.execute<{ criado_em: string; dados: { de?: { inicio?: string; fim?: string }; para?: { inicio?: string; fim?: string } } }>(sql`
        select r.criado_em, r.dados from eventos.registro_acao r
         where r.entidade = 'EVENTO' and r.entidade_id = ${eventoId} and r.acao = 'DATA_ALTERADA'
         order by r.criado_em desc limit 1`);
      const linha = resultado.rows[0];
      const { de, para } = linha?.dados ?? {};
      if (!linha || !de?.inicio || !de.fim || !para?.inicio || !para.fim) return null;
      return { em: new Date(linha.criado_em), de: { inicio: de.inicio, fim: de.fim }, para: { inicio: para.inicio, fim: para.fim } };
    },

    /** Os dias dos marcos em eventos.configuracao; o que faltar (ou estiver inválido) fica com o padrão. */
    async prazos(): Promise<PrazosDasTrilhas> {
      const linhas = await executor.select({ chave: configuracao.chave, valor: configuracao.valor }).from(configuracao).where(inArray(configuracao.chave, [...CHAVES_DE_PRAZO]));
      return prazosConfigurados(new Map(linhas.map((linha) => [linha.chave, linha.valor])));
    },

    async evento(eventoId: string): Promise<EventoDasTrilhas | null> {
      const [linha] = await executor
        .select({
          id: evento.id,
          codigo: evento.codigo,
          nome: evento.nome,
          status: evento.status,
          dataInicio: diaEmSaoPaulo(evento.inicio),
          semVoo: evento.semVoo,
          poloCodigo: polo.codigo,
          tipoSigla: tipoEvento.sigla,
          statusEscala: evento.statusEscala,
          cidade: sql<string | null>`case when ${local.cidade} is null then null else ${local.cidade} || ' (' || ${local.uf} || ')' end`,
          dataFim: sql<string>`to_char(${evento.fim} at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')`,
        })
        .from(evento)
        .leftJoin(local, eq(local.id, evento.localId))
        .leftJoin(polo, eq(polo.id, evento.poloId))
        .leftJoin(tipoEvento, eq(tipoEvento.id, evento.tipoEventoId))
        .where(and(eq(evento.id, eventoId), isNull(evento.deletedAt)));
      if (!linha) return null;
      const { tipoSigla, statusEscala, ...resto } = linha;
      return { ...resto, masterclass: tipoSigla === "MC", escalaAprovada: statusEscala === "APROVADA" || statusEscala === "COMUNICADA" };
    },

    /** Quem vai de avião no evento (convocação principal ativa com deslocamento Avião): os ids das pessoas. */
    async pessoasDeAviao(eventoId: string): Promise<string[]> {
      const linhas = await executor
        .selectDistinct({ pessoaId: convocacao.pessoaId })
        .from(convocacao)
        .innerJoin(escala, eq(escala.id, convocacao.escalaId))
        .where(and(eq(escala.eventoId, eventoId), isNull(escala.deletedAt), eq(convocacao.principal, true), eq(convocacao.deslocamento, "VOO"), inArray(convocacao.status, ATIVAS)));
      return linhas.map((linha) => linha.pessoaId);
    },

    /** Conta cada pessoa uma vez: o deslocamento é da pessoa no evento e fica na convocação principal. */
    async pessoasPorTrilha(eventoId: string): Promise<PessoasPorTrilha> {
      const linhas = await executor
        .select({ deslocamento: convocacao.deslocamento, pessoas: sql<number>`count(distinct ${convocacao.pessoaId})::int` })
        .from(convocacao)
        .innerJoin(escala, eq(escala.id, convocacao.escalaId))
        .where(and(eq(escala.eventoId, eventoId), isNull(escala.deletedAt), eq(convocacao.principal, true), inArray(convocacao.status, ATIVAS)))
        .groupBy(convocacao.deslocamento);
      const pessoas: PessoasPorTrilha = { COM_VOO: 0, SEM_VOO: 0, semClassificacao: 0 };
      for (const linha of linhas) {
        const tipo = trilhaDoDeslocamento(linha.deslocamento);
        if (tipo === null) pessoas.semClassificacao += linha.pessoas;
        else pessoas[tipo] += linha.pessoas;
      }
      return pessoas;
    },
  };
}

export type RepositorioTrilhas = ReturnType<typeof criarRepositorioTrilhas>;
