import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { eventoCancelado, STATUS_EVENTO_CANCELADO } from "../../domain/enquete";
import { contagemDeEventosDaLista, contagemDeQuemRespondeu } from "../consulta-repository";
import { poloDaPessoa } from "../sql";

describe("contagem de eventos da lista", () => {
  it("usa o mesmo status de enquete(id): só o cancelado fica de fora", () => {
    const consulta = new PgDialect().sqlToQuery(contagemDeEventosDaLista);
    expect(consulta.params).toEqual([STATUS_EVENTO_CANCELADO]);
    expect(consulta.sql).toContain("status <> $1");
    expect(consulta.sql).not.toContain("CONCLUIDO");
    expect(eventoCancelado(STATUS_EVENTO_CANCELADO)).toBe(true);
    expect(eventoCancelado("CONCLUIDO")).toBe(false);
  });

  it("o polo é o do Meu cadastro e, vazio, o do vínculo do GH", () => {
    const consulta = new PgDialect().sqlToQuery(poloDaPessoa);
    const cadastro = consulta.sql.indexOf("pessoa_evento");
    const vinculo = consulta.sql.indexOf("vinculo");
    expect(consulta.sql).toContain("coalesce");
    expect(cadastro).toBeGreaterThanOrEqual(0);
    expect(vinculo).toBeGreaterThan(cadastro);
    expect(consulta.sql).toContain("ATIVO");
  });

  it("quem só respondeu evento cancelado não entra no X de Y", () => {
    const consulta = new PgDialect().sqlToQuery(contagemDeQuemRespondeu);
    expect(consulta.params).toEqual([STATUS_EVENTO_CANCELADO]);
    expect(consulta.sql).toContain("status <> $1");
    expect(consulta.sql).toContain("count(distinct");
    expect(consulta.sql).not.toContain("CONCLUIDO");
  });
});
