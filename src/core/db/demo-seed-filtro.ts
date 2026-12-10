import { type SQL, sql } from "drizzle-orm";

/**
 * O evento não tem linha viva no manifesto. Entra na mesma consulta (NOT EXISTS), sem ida extra.
 * Só tabelas que app_eventos e app_eventos_worker já leem, mais seed_item: mensagem e trecho_voo
 * ficam de fora porque o worker não tem GRANT nelas, e o seed sempre grava o pai (convocação ou pedido).
 */
export function predicadoEventoForaDoSeed(eventoId: SQL): SQL {
  return sql`not exists (
    select 1 from (
      select e.evento_id
        from eventos.seed_item s
        join eventos.convocacao c on s.tabela = 'convocacao' and c.id = s.pk
        join eventos.escala e on e.id = c.escala_id
       where s.removido_em is null
      union
      select p.evento_id
        from eventos.seed_item s
        join eventos.pedido_sdc p on s.tabela = 'pedido_sdc' and p.id = s.pk
       where s.removido_em is null
      union
      select h.evento_id
        from eventos.seed_item s
        join eventos.hospedagem h on s.tabela = 'hospedagem' and h.id = s.pk
       where s.removido_em is null
      union
      select t.evento_id
        from eventos.seed_item s
        join eventos.trilha_escala t on s.tabela = 'trilha_escala' and t.id = s.pk
       where s.removido_em is null
      union
      select s.pk as evento_id
        from eventos.seed_item s
       where s.tabela in ('voo_previsto', 'evento') and s.removido_em is null
      union
      select e.evento_id
        from eventos.seed_item s
        join eventos.escala e on s.tabela in ('escala', 'escala_confirmada') and e.id = s.pk
       where s.removido_em is null
    ) m
    where m.evento_id = ${eventoId}
  )`;
}
