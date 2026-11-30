import { and, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";

import { polo } from "@/core/db/schema/core";
import type { Executor } from "@/core/db/database";
import { configuracao, convocacao, escala, evento, local, tipoEvento, trilhaEscala } from "@/core/db/schema/eventos";

import type { StatusConvocacao } from "../domain/convite";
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
export type PessoasDaFuncao = { eventoId: string; tipo: TipoDaTrilha | null; funcao: string; pessoas: number; /** Destas, quantas estão marcadas com Hotel. */ hotel: number };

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
      }>(sql`
        select t.tipo, t.status, t.enviada_em, ${nomeDoUsuario(sql`t.enviada_por`)} as enviada_por,
               t.aprovada_em, ${nomeDoUsuario(sql`t.aprovada_por`)} as aprovada_por,
               dev.criado_em as devolvida_em, dev.comentario as motivo, ${nomeDoUsuario(sql`dev.usuario_id`)} as devolvida_por
          from eventos.trilha_escala t
          left join lateral (
            select r.criado_em, r.comentario, r.usuario_id from eventos.registro_acao r
             where r.entidade = 'TRILHA_ESCALA' and r.entidade_id = t.id and r.acao = 'DEVOLVIDA'
             order by r.criado_em desc limit 1
          ) dev on t.status = 'DEVOLVIDA'
         where t.evento_id = ${eventoId}`);
      return resultado.rows.map((linha) => ({
        tipo: linha.tipo as TipoDaTrilha,
        status: linha.status as StatusDaTrilha,
        enviadaEm: data(linha.enviada_em),
        enviadaPor: linha.enviada_por,
        aprovadaEm: data(linha.aprovada_em),
        aprovadaPor: linha.aprovada_por,
        devolucao: linha.devolvida_em ? { em: new Date(linha.devolvida_em), motivo: linha.motivo, por: linha.devolvida_por } : null,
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

    /** Quantas pessoas cada função tem em cada trilha, nos eventos pedidos. Cada pessoa conta uma vez, na função principal. */
    async pessoasPorFuncao(eventoIds: readonly string[]): Promise<PessoasDaFuncao[]> {
      if (eventoIds.length === 0) return [];
      const resultado = await executor.execute<{ evento_id: string; deslocamento: string | null; funcao: string; pessoas: number; hotel: number }>(sql`
        select e.evento_id, c.deslocamento, coalesce(f.nome, 'Função sem nome') as funcao, count(distinct c.pessoa_id)::int as pessoas,
               count(distinct c.pessoa_id) filter (where c.precisa_hotel)::int as hotel
          from eventos.convocacao c
          join eventos.escala e on e.id = c.escala_id and e.deleted_at is null
          left join eventos.funcao f on f.id = e.funcao_id
         where e.evento_id in (${sql.join(eventoIds.map((id) => sql`${id}::uuid`), sql`, `)}) and c.principal and c.status in ('SUGERIDA', 'CONVIDADA', 'ACEITA')
         group by e.evento_id, c.deslocamento, f.nome
         order by e.evento_id, pessoas desc, funcao`);
      return resultado.rows.map((linha) => ({ eventoId: linha.evento_id, tipo: trilhaDoDeslocamento(linha.deslocamento), funcao: linha.funcao, pessoas: linha.pessoas, hotel: linha.hotel }));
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
