import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import { polo } from "@/core/db/schema/core";
import type { Executor } from "@/core/db/database";
import { configuracao, convocacao, escala, evento, tipoEvento, trilhaEscala } from "@/core/db/schema/eventos";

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
  status: StatusDaTrilha;
  instante: Date;
  /** Grava enviada_em/por. */
  enviadaPor?: string;
  /** Grava aprovada_em/por. */
  aprovadaPor?: string;
  /** Zera aprovada_em/por (reabertura). */
  limparAprovacao?: boolean;
};

export type EventoDasTrilhas = {
  id: string;
  /** Status do evento no IAM Control (PLANEJADO, CANCELADO...). */
  status: string;
  /** AAAA-MM-DD no fuso de São Paulo. */
  dataInicio: string;
  semVoo: boolean;
  poloCodigo: string | null;
  masterclass: boolean;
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

    /**
     * Leva a mudança para as duas trilhas do evento, criando as que faltam. Devolve cada trilha com o status que tinha
     * antes. Chamado com o evento travado, na mesma transação da mudança de status da escala.
     */
    async mudarTodas(eventoId: string, { status, instante, enviadaPor, aprovadaPor, limparAprovacao }: MudancaDasTrilhas): Promise<{ id: string; tipo: TipoDaTrilha; statusAnterior: StatusDaTrilha }[]> {
      const existentes = (await executor.select(COLUNAS).from(trilhaEscala).where(eq(trilhaEscala.eventoId, eventoId)).for("update")).map(comoTrilha);
      const faltam = TIPOS_DE_TRILHA.filter((tipo) => !existentes.some((trilha) => trilha.tipo === tipo));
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
        .where(eq(trilhaEscala.eventoId, eventoId));

      return [...existentes, ...criadas]
        .map((trilha) => ({ id: trilha.id, tipo: trilha.tipo, statusAnterior: trilha.status }))
        .sort((a, b) => TIPOS_DE_TRILHA.indexOf(a.tipo) - TIPOS_DE_TRILHA.indexOf(b.tipo));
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
        })
        .from(evento)
        .leftJoin(polo, eq(polo.id, evento.poloId))
        .leftJoin(tipoEvento, eq(tipoEvento.id, evento.tipoEventoId))
        .where(and(eq(evento.id, eventoId), isNull(evento.deletedAt)));
      if (!linha) return null;
      const { tipoSigla, ...resto } = linha;
      return { ...resto, masterclass: tipoSigla === "MC" };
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
