import { and, eq, inArray, ne, sql } from "drizzle-orm";

import type { Executor } from "@/core/db/database";
import { registrarAcao } from "@/core/db/registro-acao";
import { pedidoSdc, vooPrevisto } from "@/core/db/schema/eventos";

import type { PreferenciaDeHorario } from "../domain/pedido";
import type { AndamentoDoPedido, LogisticaDoEvento, VooDaPessoa, VooPrevisto } from "../domain/voo-previsto";

// Voo previsto (docs/07 §4.11) no banco, e as leituras da logística do evento que dependem de quem vai de avião.
// Recebe o executor da transação do fluxo. A agência não tem leitura nenhuma aqui.

const comoVoo = (linha: typeof vooPrevisto.$inferSelect): VooPrevisto => ({
  origemCidade: linha.origemCidade,
  destinoCidade: linha.destinoCidade,
  dataIda: linha.dataIda,
  dataVolta: linha.dataVolta,
  // preferencia_* têm CHECK no banco com os valores de PreferenciaDeHorario.
  preferenciaIda: linha.preferenciaIda as PreferenciaDeHorario | null,
  preferenciaVolta: linha.preferenciaVolta as PreferenciaDeHorario | null,
  observacao: linha.observacao,
});

export function criarRepositorioVoosPrevistos(executor: Executor) {
  return {
    async salvar(eventoId: string, pessoaId: string, voo: VooPrevisto, { usuarioId, instante }: { usuarioId: string; instante: Date }): Promise<"CRIADO" | "ALTERADO"> {
      const [existente] = await executor.select({ pessoaId: vooPrevisto.pessoaId }).from(vooPrevisto).where(and(eq(vooPrevisto.eventoId, eventoId), eq(vooPrevisto.pessoaId, pessoaId))).for("update");
      if (existente) {
        await executor.update(vooPrevisto).set({ ...voo, atualizadoEm: instante }).where(and(eq(vooPrevisto.eventoId, eventoId), eq(vooPrevisto.pessoaId, pessoaId)));
        return "ALTERADO";
      }
      await executor.insert(vooPrevisto).values({ eventoId, pessoaId, ...voo, criadoPor: usuarioId, criadoEm: instante, atualizadoEm: instante });
      return "CRIADO";
    },

    /** false = não havia voo previsto. */
    async remover(eventoId: string, pessoaId: string): Promise<boolean> {
      const apagados = await executor.delete(vooPrevisto).where(and(eq(vooPrevisto.eventoId, eventoId), eq(vooPrevisto.pessoaId, pessoaId))).returning({ pessoaId: vooPrevisto.pessoaId });
      return apagados.length === 1;
    },

    /** O voo de cada pessoa pedida no evento: os pedidos que não foram cancelados e o voo previsto, se houver. */
    async voosDasPessoas(eventoId: string, pessoaIds: readonly string[]): Promise<VooDaPessoa[]> {
      if (pessoaIds.length === 0) return [];
      const [pedidos, previstos] = await Promise.all([
        executor
          .select({ pessoaId: pedidoSdc.pessoaId, referencia: pedidoSdc.referencia, situacao: pedidoSdc.situacao, andamento: pedidoSdc.andamento, andamentoMotivo: pedidoSdc.andamentoMotivo })
          .from(pedidoSdc)
          .where(and(eq(pedidoSdc.eventoId, eventoId), eq(pedidoSdc.tipo, "VOO"), ne(pedidoSdc.situacao, "CANCELADO"), inArray(pedidoSdc.pessoaId, [...pessoaIds])))
          .orderBy(pedidoSdc.referencia),
        executor.select().from(vooPrevisto).where(and(eq(vooPrevisto.eventoId, eventoId), inArray(vooPrevisto.pessoaId, [...pessoaIds]))),
      ]);
      return pessoaIds.map((pessoaId) => {
        const previsto = previstos.find((linha) => linha.pessoaId === pessoaId);
        return {
          pessoaId,
          // situacao tem CHECK no banco; o cancelado ficou de fora na consulta.
          pedidos: pedidos
            .filter((pedido) => pedido.pessoaId === pessoaId)
            .map(({ referencia, situacao, andamento, andamentoMotivo }) => ({ referencia, situacao: situacao as "PEDIDO" | "EMITIDO" | "ALTERADO", andamento: andamento as AndamentoDoPedido | null, andamentoMotivo })),
          previsto: previsto ? comoVoo(previsto) : null,
        };
      });
    },

    async nomes(pessoaIds: readonly string[]): Promise<Map<string, string>> {
      if (pessoaIds.length === 0) return new Map();
      const ids = sql.join(pessoaIds.map((id) => sql`${id}::uuid`), sql`, `);
      const resultado = await executor.execute<{ id: string; nome: string }>(sql`select p.id, coalesce(p.nome_social, p.nome_completo) as nome from core.pessoa p where p.id in (${ids})`);
      return new Map(resultado.rows.map((linha) => [linha.id, linha.nome]));
    },

    /**
     * A logística do evento para o "concluído": de quem vai de avião (`deAviao`), quantos têm voo emitido; e de quem
     * precisa de hotel (as três origens), quantos estão num quarto de hospedagem com a reserva registrada pela agência.
     */
    async logisticaDoEvento(eventoId: string, deAviao: readonly string[]): Promise<LogisticaDoEvento> {
      const voos = await this.voosDasPessoas(eventoId, deAviao);
      const [hotel] = (
        await executor.execute<{ sem_hospedagem: boolean; precisam: number; com_reserva: number }>(sql`
          with precisam as (
            select c.pessoa_id from eventos.convocacao c join eventos.escala es on es.id = c.escala_id and es.deleted_at is null
             where es.evento_id = ${eventoId} and c.principal and c.precisa_hotel and c.status in ('SUGERIDA', 'CONVIDADA', 'ACEITA')
            union
            select v.pessoa_id from eventos.pedido_sdc v where v.evento_id = ${eventoId} and v.tipo = 'VOO' and v.situacao <> 'CANCELADO' and v.precisa_hotel
            union
            select hp.pessoa_id from eventos.hospedagem_pessoa hp where hp.evento_id = ${eventoId}
          )
          select ev.sem_hospedagem,
                 (select count(*)::int from precisam) as precisam,
                 (select count(*)::int from precisam pr
                   where exists (
                     select 1 from eventos.quarto_ocupante o
                       join eventos.quarto q on q.id = o.quarto_id
                       join eventos.hospedagem h on h.id = q.hospedagem_id
                       join eventos.pedido_sdc p on p.id = h.pedido_id
                      where o.evento_id = ${eventoId} and o.pessoa_id = pr.pessoa_id and p.situacao = 'EMITIDO')) as com_reserva
            from eventos.evento ev where ev.id = ${eventoId}`)
      ).rows;
      const precisam = hotel?.precisam ?? 0;
      return {
        voos: { deAviao: deAviao.length, emitidos: voos.filter((voo) => voo.pedidos.length > 0 && voo.pedidos.every((pedido) => pedido.situacao === "EMITIDO")).length },
        hotel: { precisam, comReserva: hotel?.com_reserva ?? 0, naoSeAplica: precisam === 0 || (hotel?.sem_hospedagem ?? false) },
      };
    },

    /** Histórico do voo previsto: é do evento, com a pessoa em `em_nome_de_pessoa_id` (como quem é acrescentado na Hospedagem). */
    registrar(entrada: { eventoId: string; pessoaId: string; acao: string; usuarioId: string; dados?: Record<string, unknown> }): Promise<void> {
      return registrarAcao(executor, { entidade: "EVENTO", entidadeId: entrada.eventoId, eventoId: entrada.eventoId, acao: entrada.acao, emNomeDePessoaId: entrada.pessoaId, usuarioId: entrada.usuarioId, dados: entrada.dados });
    },
  };
}

export type RepositorioVoosPrevistos = ReturnType<typeof criarRepositorioVoosPrevistos>;
