import { and, eq, isNull, sql } from "drizzle-orm";

import { polo } from "@/core/db/schema/core";
import type { Executor } from "@/core/db/database";
import { registrarAcao } from "@/core/db/registro-acao";
import { evento, local, tipoEvento } from "@/core/db/schema/eventos";

import type { StatusEscala } from "../domain/calendario";
import { ORIGEM_DA_EDICAO_HUMANA, origemGravadaPelaTela } from "../domain/origem-do-publico";
import type { StatusEvento } from "../domain/turma";

// Dados do evento que o Resumo mostra e os que o time edita (expectativa de público e fila).

export type EventoDoResumo = {
  id: string;
  nome: string;
  codigo: string | null;
  edicao: string | null;
  alunosConfirmados: number | null;
  tipoSigla: string | null;
  tipoNome: string | null;
  poloCodigo: string | null;
  poloNome: string | null;
  dataInicio: string;
  dataFim: string;
  local: { nome: string; cidade: string; uf: string } | null;
  status: StatusEvento;
  statusEscala: StatusEscala;
  expectativaPublico: number | null;
  /** META, INSCRITOS, MANUAL ou nulo (ainda não classificado). */
  publicoOrigem: string | null;
  pessoasNaFila: number | null;
  /** A regra de vagas do tipo calcula alguma função pelas pessoas na fila. */
  regraPedeFila: boolean;
  /** Códigos habilitados no tipo. Vazio quando o evento não tem tipo. */
  funcoesHabilitadas: string[];
  /** Nulo: Treinador não gera vaga. A tela só mostra o campo se o tipo contém TREINADOR. */
  vagasTreinador: number | null;
  aprovadoEm: Date | null;
  sincronizadoEm: Date | null;
  /** Versão para o compare-and-set, com microssegundos (o Date do JS perderia a precisão). */
  atualizadoEm: string;
};

const diaEmSaoPaulo = (coluna: typeof evento.inicio | typeof evento.fim) =>
  sql<string>`to_char(${coluna} at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')`;

const versao = sql<string>`to_char(${evento.atualizadoEm} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** Marcadores da logística guardados no evento: o time decide por evento e pode desfazer. */
export type MarcadorDaLogistica = "SEM_VOO" | "SEM_HOSPEDAGEM";

const colunaDoMarcador = (marcador: MarcadorDaLogistica) => {
  switch (marcador) {
    case "SEM_VOO":
      return evento.semVoo;
    case "SEM_HOSPEDAGEM":
      return evento.semHospedagem;
    default: {
      const desconhecido: never = marcador;
      throw new Error(`marcador desconhecido: ${String(desconhecido)}`);
    }
  }
};

export function criarRepositorioEvento(executor: Executor) {
  return {
    /** Nulo = o evento não existe (ou foi apagado). */
    async marcadoresDaLogistica(eventoId: string): Promise<{ semVoo: boolean; semHospedagem: boolean } | null> {
      const [linha] = await executor
        .select({ semVoo: evento.semVoo, semHospedagem: evento.semHospedagem })
        .from(evento)
        .where(and(eq(evento.id, eventoId), isNull(evento.deletedAt)));
      return linha ?? null;
    },

    /** Só grava se o valor muda. false = já estava assim (ou o evento sumiu). */
    async definirMarcadorDaLogistica(eventoId: string, marcador: MarcadorDaLogistica, valor: boolean): Promise<boolean> {
      const coluna = colunaDoMarcador(marcador);
      const alterados = await executor
        .update(evento)
        .set(marcador === "SEM_VOO" ? { semVoo: valor } : { semHospedagem: valor })
        .where(and(eq(evento.id, eventoId), isNull(evento.deletedAt), eq(coluna, !valor)))
        .returning({ id: evento.id });
      return alterados.length === 1;
    },

    async registrarMarcadorDaLogistica(
      eventoId: string,
      { marcador, valor, usuarioId, motivo }: { marcador: MarcadorDaLogistica; valor: boolean; usuarioId: string; motivo?: string },
    ): Promise<void> {
      await registrarAcao(executor, {
        entidade: "EVENTO",
        entidadeId: eventoId,
        eventoId,
        acao: `${marcador}_${valor ? "MARCADO" : "DESFEITO"}`,
        usuarioId,
        dados: motivo ? { motivo } : {},
      });
    },

    async dadosDoEvento(eventoId: string): Promise<EventoDoResumo | null> {
      const [linha] = await executor
        .select({
          id: evento.id,
          nome: evento.nome,
          codigo: evento.codigo,
          edicao: evento.edicao,
          alunosConfirmados: evento.alunosConfirmados,
          tipoSigla: tipoEvento.sigla,
          tipoNome: tipoEvento.nome,
          poloCodigo: polo.codigo,
          poloNome: polo.nome,
          dataInicio: diaEmSaoPaulo(evento.inicio),
          dataFim: diaEmSaoPaulo(evento.fim),
          localNome: local.nome,
          localCidade: local.cidade,
          localUf: local.uf,
          status: evento.status,
          statusEscala: evento.statusEscala,
          expectativaPublico: evento.expectativaPublico,
          publicoOrigem: evento.publicoOrigem,
          pessoasNaFila: evento.pessoasNaFila,
          regraPedeFila: sql<boolean>`coalesce(${tipoEvento.regraVagas}::text like '%pessoas_na_fila%', false)`,
          funcoesHabilitadas: tipoEvento.funcoesHabilitadas,
          vagasTreinador: evento.vagasTreinador,
          aprovadoEm: evento.aprovadoEm,
          sincronizadoEm: evento.sincronizadoEm,
          atualizadoEm: versao,
        })
        .from(evento)
        .leftJoin(tipoEvento, eq(tipoEvento.id, evento.tipoEventoId))
        .leftJoin(polo, eq(polo.id, evento.poloId))
        .leftJoin(local, eq(local.id, evento.localId))
        .where(and(eq(evento.id, eventoId), isNull(evento.deletedAt)));
      if (!linha) return null;
      const { localNome, localCidade, localUf, ...resto } = linha;
      return {
        ...resto,
        // status e status_escala têm CHECK no banco com esses valores.
        status: resto.status as StatusEvento,
        statusEscala: resto.statusEscala as StatusEscala,
        funcoesHabilitadas: resto.funcoesHabilitadas ?? [],
        local: localNome !== null && localCidade !== null && localUf !== null ? { nome: localNome, cidade: localCidade, uf: localUf } : null,
      };
    },

    /** Compare-and-set em atualizado_em. false = o evento mudou (ou sumiu) desde a leitura. */
    async atualizarDadosDoEvento(
      eventoId: string,
      dados: { expectativaPublico: number | null; pessoasNaFila: number | null; vagasTreinador: number | null },
      { versaoEsperada, instante, expectativaJaGravada }: { versaoEsperada: string; instante: Date; expectativaJaGravada: number | null },
    ): Promise<boolean> {
      // A tela não escolhe a origem. MANUAL só entra se o público mudou em relação à leitura deste save.
      const origem = origemGravadaPelaTela(expectativaJaGravada, dados.expectativaPublico, null);
      const alterados = await executor
        .update(evento)
        .set({
          expectativaPublico: dados.expectativaPublico,
          pessoasNaFila: dados.pessoasNaFila,
          vagasTreinador: dados.vagasTreinador,
          ...(origem === ORIGEM_DA_EDICAO_HUMANA ? { publicoOrigem: ORIGEM_DA_EDICAO_HUMANA } : {}),
          atualizadoEm: instante,
        })
        .where(and(eq(evento.id, eventoId), isNull(evento.deletedAt), sql`${evento.atualizadoEm} = ${versaoEsperada}::timestamptz`))
        .returning({ id: evento.id });
      return alterados.length === 1;
    },

    async registrarDadosAlterados(
      eventoId: string,
      { de, para, usuarioId }: { de: Record<string, number | string | null>; para: Record<string, number | string | null>; usuarioId: string },
    ): Promise<void> {
      await registrarAcao(executor, { entidade: "EVENTO", entidadeId: eventoId, eventoId, acao: "DADOS_DO_EVENTO_ALTERADOS", usuarioId, dados: { de, para } });
    },
  };
}

export type RepositorioEvento = ReturnType<typeof criarRepositorioEvento>;
