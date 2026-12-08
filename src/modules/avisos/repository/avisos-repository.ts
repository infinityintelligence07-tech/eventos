import { inArray, like, sql } from "drizzle-orm";

import type { Executor } from "@/core/db/database";
import { predicadoEventoForaDoSeed } from "@/core/db/demo-seed-filtro";
import { aviso, configuracao } from "@/core/db/schema/eventos";

import { type Audiencia, type Aviso, audienciasDoLeitor, type LeitorDeAvisos, type NovoAviso, type TipoDeAviso, tiposDesligados } from "../domain/aviso";

// Avisos no banco (docs/07 §4.13). Recebe o executor da transação do fluxo, o banco de leitura ou a conexão do worker.

export type FiltroDeAvisos = { soNaoLidos?: boolean; tipos?: readonly TipoDeAviso[]; eventoId?: string | null; avisoId?: string; limite: number };

/** Só os públicos do leitor, e nunca o aviso da ação que ele mesmo fez. */
function doLeitor(leitor: LeitorDeAvisos) {
  const audiencias = audienciasDoLeitor(leitor);
  const lista = sql.join(audiencias.map((audiencia) => sql`${audiencia}`), sql`, `);
  const daAgencia = "acessoSdcId" in leitor;
  return {
    vazio: audiencias.length === 0,
    lido: daAgencia ? sql`l.acesso_sdc_id = ${leitor.acessoSdcId}` : sql`l.usuario_id = ${leitor.usuarioId}`,
    recebe: daAgencia ? sql`a.audiencia in (${lista})` : sql`a.audiencia in (${lista}) and a.autor_usuario_id is distinct from ${leitor.usuarioId}`,
    quem: daAgencia ? { usuarioId: null, acessoSdcId: leitor.acessoSdcId } : { usuarioId: leitor.usuarioId, acessoSdcId: null },
  };
}

export function criarRepositorioAvisos(executor: Executor) {
  return {
    /** Grava os avisos que ainda não existem (pela chave). Devolve quantos entraram. */
    async criar(avisos: readonly NovoAviso[]): Promise<number> {
      if (avisos.length === 0) return 0;
      const valores = sql.join(
        avisos.map(
          (novo) =>
            sql`(${novo.tipo}, ${novo.audiencia}, ${novo.eventoId ?? null}::uuid, ${novo.titulo}, ${novo.detalhe}, ${novo.href}, ${novo.chave}, ${novo.autorUsuarioId ?? null}::uuid)`,
        ),
        sql`, `,
      );
      const gravados = await executor.execute<{ id: string }>(sql`
        insert into eventos.aviso (tipo, audiencia, evento_id, titulo, detalhe, href, chave, autor_usuario_id)
        select v.tipo, v.audiencia, v.evento_id, v.titulo, v.detalhe, v.href, v.chave, v.autor
          from (values ${valores}) as v(tipo, audiencia, evento_id, titulo, detalhe, href, chave, autor)
         where v.evento_id is null or ${predicadoEventoForaDoSeed(sql`v.evento_id`)}
        on conflict (chave) do nothing
        returning id`);
      return gravados.rows.length;
    },

    /** Os tipos que a líder desligou em Configurações › Avisos. */
    async desligados(): Promise<Set<TipoDeAviso>> {
      const linhas = await executor.select({ chave: configuracao.chave, valor: configuracao.valor }).from(configuracao).where(like(configuracao.chave, "aviso\\_%"));
      return tiposDesligados(new Map(linhas.map((linha) => [linha.chave, linha.valor])));
    },

    /** Os avisos do leitor, o mais novo primeiro. */
    async doLeitor(leitor: LeitorDeAvisos, { soNaoLidos = false, tipos, eventoId, avisoId, limite }: FiltroDeAvisos): Promise<Aviso[]> {
      const filtro = doLeitor(leitor);
      if (filtro.vazio || (tipos && tipos.length === 0)) return [];
      const resultado = await executor.execute<{ id: string; tipo: string; titulo: string; detalhe: string; href: string; evento_id: string | null; criado_em: string; lido: boolean }>(sql`
        select a.id, a.tipo, a.titulo, a.detalhe, a.href, a.evento_id, a.criado_em, (l.aviso_id is not null) as lido
          from eventos.aviso a
          left join eventos.aviso_lido l on l.aviso_id = a.id and ${filtro.lido}
         where ${filtro.recebe}
           and (${!soNaoLidos} or l.aviso_id is null)
           and (${eventoId ?? null}::uuid is null or a.evento_id = ${eventoId ?? null}::uuid)
           and (${avisoId ?? null}::uuid is null or a.id = ${avisoId ?? null}::uuid)
           ${tipos ? sql`and a.tipo in (${sql.join(tipos.map((tipo) => sql`${tipo}`), sql`, `)})` : sql``}
         order by a.criado_em desc, a.id desc
         limit ${limite}`);
      // tipo tem CHECK no banco com os valores de TipoDeAviso.
      return resultado.rows.map((linha) => ({ id: linha.id, tipo: linha.tipo as TipoDeAviso, titulo: linha.titulo, detalhe: linha.detalhe, href: linha.href, eventoId: linha.evento_id, criadoEm: new Date(linha.criado_em), lido: linha.lido }));
    },

    async contar(leitor: LeitorDeAvisos): Promise<{ total: number; naoLidos: number }> {
      const filtro = doLeitor(leitor);
      if (filtro.vazio) return { total: 0, naoLidos: 0 };
      const resultado = await executor.execute<{ total: number; nao_lidos: number }>(sql`
        select count(*)::int as total, count(*) filter (where l.aviso_id is null)::int as nao_lidos
          from eventos.aviso a
          left join eventos.aviso_lido l on l.aviso_id = a.id and ${filtro.lido}
         where ${filtro.recebe}`);
      return { total: resultado.rows[0]?.total ?? 0, naoLidos: resultado.rows[0]?.nao_lidos ?? 0 };
    },

    /** Marca como lido um aviso do leitor (ou todos, sem `avisoId`). Só toca avisos que ele recebe. Devolve quantos. */
    async marcarComoLido(leitor: LeitorDeAvisos, { avisoId, instante }: { avisoId?: string; instante: Date }): Promise<number> {
      const filtro = doLeitor(leitor);
      if (filtro.vazio) return 0;
      const resultado = await executor.execute<{ aviso_id: string }>(sql`
        insert into eventos.aviso_lido (aviso_id, usuario_id, acesso_sdc_id, lido_em)
        select a.id, ${filtro.quem.usuarioId}::uuid, ${filtro.quem.acessoSdcId}::uuid, ${instante.toISOString()}::timestamptz
          from eventos.aviso a
          left join eventos.aviso_lido l on l.aviso_id = a.id and ${filtro.lido}
         where ${filtro.recebe} and l.aviso_id is null
           and (${avisoId ?? null}::uuid is null or a.id = ${avisoId ?? null}::uuid)
        on conflict do nothing
        returning aviso_id`);
      return resultado.rows.length;
    },

    /** Apaga os avisos criados antes do instante (com as marcas de lido). */
    async apagarAntigos(antesDe: Date): Promise<number> {
      const resultado = await executor.execute<{ id: string }>(sql`delete from eventos.aviso where criado_em < ${antesDe.toISOString()}::timestamptz returning id`);
      return resultado.rows.length;
    },

    /** Eventos que já têm o aviso de concluído (para não montar de novo o que a chave ia recusar). */
    async eventosComAviso(tipo: TipoDeAviso, eventoIds: readonly string[]): Promise<Set<string>> {
      if (eventoIds.length === 0) return new Set();
      const linhas = await executor.select({ eventoId: aviso.eventoId }).from(aviso).where(sql`${aviso.tipo} = ${tipo} and ${inArray(aviso.eventoId, [...eventoIds])}`);
      return new Set(linhas.flatMap((linha) => (linha.eventoId ? [linha.eventoId] : [])));
    },
  };
}

export type RepositorioAvisos = ReturnType<typeof criarRepositorioAvisos>;
export type { Audiencia };
