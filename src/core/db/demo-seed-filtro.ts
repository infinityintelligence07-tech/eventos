import { type SQL, sql } from "drizzle-orm";

/**
 * O evento não tem linha viva no manifesto. Entra na mesma consulta (NOT EXISTS), sem ida extra.
 * Só tabelas que app_eventos e app_eventos_worker já leem, mais seed_item: mensagem e trecho_voo
 * ficam de fora porque o worker não tem GRANT nelas, e o seed sempre grava o pai (convocação ou pedido).
 */
export function predicadoEventoForaDoSeed(eventoId: SQL): SQL {
  return sql`not exists (
    select 1 from eventos.seed_item s
     where s.removido_em is null
       and (
         (s.tabela = 'convocacao' and exists (
            select 1 from eventos.convocacao c
              join eventos.escala e on e.id = c.escala_id
             where c.id = s.pk and e.evento_id = ${eventoId}))
         or (s.tabela = 'pedido_sdc' and exists (
            select 1 from eventos.pedido_sdc p where p.id = s.pk and p.evento_id = ${eventoId}))
         or (s.tabela = 'hospedagem' and exists (
            select 1 from eventos.hospedagem h where h.id = s.pk and h.evento_id = ${eventoId}))
         or (s.tabela = 'quarto' and exists (
            select 1 from eventos.quarto q
              join eventos.hospedagem h on h.id = q.hospedagem_id
             where q.id = s.pk and h.evento_id = ${eventoId}))
         or (s.tabela = 'quarto_ocupante' and exists (
            select 1 from eventos.quarto_ocupante o
             where o.quarto_id = s.pk and o.pessoa_id = s.pk2 and o.evento_id = ${eventoId}))
         or (s.tabela = 'trilha_escala' and exists (
            select 1 from eventos.trilha_escala t where t.id = s.pk and t.evento_id = ${eventoId}))
         or (s.tabela = 'voo_previsto' and s.pk = ${eventoId})
       )
  )`;
}
