import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { eventoCancelado, STATUS_EVENTO_CANCELADO } from "../../domain/enquete";
import { contagemDeEventosDaLista, contagemDeQuemRespondeu } from "../consulta-repository";

describe("contagem de eventos da lista", () => {
  it("usa o mesmo status de enquete(id): só o cancelado fica de fora", () => {
    const consulta = new PgDialect().sqlToQuery(contagemDeEventosDaLista);
    expect(consulta.params).toEqual([STATUS_EVENTO_CANCELADO]);
    expect(consulta.sql).toContain("status <> $1");
    expect(consulta.sql).not.toContain("CONCLUIDO");
    expect(eventoCancelado(STATUS_EVENTO_CANCELADO)).toBe(true);
    expect(eventoCancelado("CONCLUIDO")).toBe(false);
  });

  it("quem só respondeu evento cancelado não entra no X de Y", () => {
    const consulta = new PgDialect().sqlToQuery(contagemDeQuemRespondeu);
    expect(consulta.params).toEqual([STATUS_EVENTO_CANCELADO]);
    expect(consulta.sql).toContain("status <> $1");
    expect(consulta.sql).toContain("count(distinct");
    expect(consulta.sql).not.toContain("CONCLUIDO");
  });
});
