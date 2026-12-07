import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { Executor } from "@/core/db/database";
import { type AutoriaDoRegistro, registrarAcao } from "@/core/db/registro-acao";
import { convocacao, escala, evento, funcao, tipoEvento } from "@/core/db/schema/eventos";

import { convocacoesContaveisSchema } from "../domain/vagas";
import type { RepositorioVagas, TransacaoVagas } from "../service/gerar-vagas";
import { funcoesHabilitadasTravadas } from "./trava-do-tipo";

/** Horário das vagas geradas pela regra até o time ajustar a escala. */
export const HORARIO_PADRAO = { inicio: "08:00", fim: "18:00" } as const;

/**
 * Com um Executor de transação, `db.transaction` vira savepoint dentro da transação do fluxo.
 * `autoria`: quem pediu o recálculo (alguém do time) ou SISTEMA (a sincronização de turmas).
 */
export function criarRepositorioVagas(db: Executor, autoria: AutoriaDoRegistro): RepositorioVagas {
  return {
    comEventoTravado(eventoId, trabalho) {
      return db.transaction(async (tx) => {
        // Trava o evento antes de ler (o Postgres não aceita FOR UPDATE OF com schema no nome).
        const [travado] = await tx
          .select({ id: evento.id, tipoEventoId: evento.tipoEventoId })
          .from(evento)
          .where(and(eq(evento.id, eventoId), isNull(evento.deletedAt)))
          .for("update");
        if (!travado) return trabalho(null);
        const funcoesHabilitadas = await funcoesHabilitadasTravadas(tx, travado.tipoEventoId);

        const [linhaEvento] = await tx
          .select({
            id: evento.id,
            status: evento.status,
            statusEscala: evento.statusEscala,
            expectativaPublico: evento.expectativaPublico,
            pessoasNaFila: evento.pessoasNaFila,
            vagasTreinador: evento.vagasTreinador,
            // Primeiro dia do evento no horário de Brasília.
            dataInicio: sql<string>`to_char(${evento.inicio} AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')`,
            regraVagas: tipoEvento.regraVagas,
          })
          .from(evento)
          .leftJoin(tipoEvento, eq(tipoEvento.id, evento.tipoEventoId))
          .where(eq(evento.id, eventoId));

        if (!linhaEvento) return trabalho(null);

        // Uma consulta só: as linhas da regra e, no mesmo comando, as convocações do evento
        // (também as manuais). Sem linhas, o full join ainda devolve a contagem. O domínio filtra
        // apoio, status e pessoa repetida. Outra ida ao banco custaria ~115 ms na VPS.
        const lidas = await tx.execute<{
          id: string | null;
          funcao: string | null;
          quantidade: number | null;
          convocacoes: number | null;
          confirmada: boolean | null;
          apoio: unknown;
        }>(sql`
          select linhas.id, linhas.funcao, linhas.quantidade, linhas.convocacoes, linhas.confirmada, apoio.lista as apoio
            from (
              select ${escala.id} as id, ${funcao.codigo} as funcao, ${escala.quantidadeVagas} as quantidade,
                     (select count(*)::int from ${convocacao} where ${convocacao.escalaId} = ${escala.id}) as convocacoes,
                     (${escala.confirmadaEm} is not null) as confirmada, ${escala.criadoEm} as criado_em
                from ${escala}
                inner join ${funcao} on ${funcao.id} = ${escala.funcaoId}
               where ${escala.eventoId} = ${eventoId} and ${escala.origem} = 'REGRA' and ${escala.deletedAt} is null
            ) linhas
            full join (
              select coalesce(json_agg(json_build_object(
                       'pessoaId', c.pessoa_id::text,
                       'funcao', f.codigo,
                       'status', c.status
                     )), '[]'::json) as lista
                from ${convocacao} c
                join ${escala} e on e.id = c.escala_id and e.deleted_at is null
                join ${funcao} f on f.id = e.funcao_id
               where e.evento_id = ${eventoId} and c.status = 'ACEITA'
            ) apoio on true
           order by linhas.criado_em nulls last, linhas.id
        `);
        if (lidas.rows.length === 0) {
          throw new Error("A consulta da escala não devolveu a contagem de escalados.");
        }
        const linhas = lidas.rows.flatMap((linha) =>
          linha.id === null || linha.funcao === null || linha.quantidade === null || linha.convocacoes === null
            ? []
            : [{ id: linha.id, funcao: linha.funcao, quantidade: linha.quantidade, convocacoes: linha.convocacoes, confirmada: linha.confirmada === true }],
        );

        const transacao: TransacaoVagas = {
          evento: {
            ...linhaEvento,
            regraVagas: linhaEvento.regraVagas ?? {},
            funcoesHabilitadas,
            convocacoes: convocacoesContaveisSchema.parse(lidas.rows[0]?.apoio ?? []),
          },
          linhasDaRegra: linhas,
          async aplicar(plano) {
            const codigos = plano.inserir.map((item) => item.funcao);
            const funcoes = codigos.length
              ? await tx
                  .select({ id: funcao.id, codigo: funcao.codigo })
                  .from(funcao)
                  .where(and(inArray(funcao.codigo, codigos), eq(funcao.ativo, true)))
              : [];
            const idPorCodigo = new Map(funcoes.map((item) => [item.codigo, item.id]));
            const funcoesNaoCadastradas = codigos.filter((codigo) => !idPorCodigo.has(codigo));
            const agora = new Date();

            const novas = plano.inserir.flatMap((item) => {
              const funcaoId = idPorCodigo.get(item.funcao);
              return funcaoId
                ? [
                    {
                      eventoId,
                      funcaoId,
                      data: linhaEvento.dataInicio,
                      horaInicio: HORARIO_PADRAO.inicio,
                      horaFim: HORARIO_PADRAO.fim,
                      quantidadeVagas: item.quantidade,
                      status: "ABERTA",
                      origem: "REGRA",
                    },
                  ]
                : [];
            });
            if (novas.length) await tx.insert(escala).values(novas);

            for (const item of plano.atualizar) {
              await tx
                .update(escala)
                .set({ quantidadeVagas: item.quantidade, atualizadoEm: agora })
                .where(eq(escala.id, item.id));
            }
            if (plano.remover.length) {
              await tx
                .update(escala)
                .set({ deletedAt: agora, atualizadoEm: agora })
                .where(inArray(escala.id, plano.remover.map((item) => item.id)));
            }

            await registrarAcao(tx, {
              ...autoria,
              entidade: "VAGA",
              entidadeId: eventoId,
              eventoId,
              acao: "VAGAS_RECALCULADAS",
              dados: {
                inserir: plano.inserir.map(({ funcao: codigo, quantidade }) => ({ funcao: codigo, quantidade })),
                atualizar: plano.atualizar.map(({ id, funcao: codigo, quantidade }) => ({ escalaId: id, funcao: codigo, quantidade })),
                remover: plano.remover.map(({ id, funcao: codigo }) => ({ escalaId: id, funcao: codigo })),
                funcoesNaoCadastradas,
              },
            });

            if (linhaEvento.statusEscala === "SEM_ESCALA" && novas.length) {
              await tx
                .update(evento)
                .set({ statusEscala: "RASCUNHO", atualizadoEm: agora })
                .where(eq(evento.id, eventoId));
            }
            return { funcoesNaoCadastradas };
          },
        };

        return trabalho(transacao);
      });
    },
  };
}
