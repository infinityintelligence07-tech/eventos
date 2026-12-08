import { describe, expect, it } from "vitest";

import { salvarDadosDoEventoSchema } from "../schemas";
import { lerVagasTreinador, MENSAGEM_VAGAS_TREINADOR } from "../vagas-treinador";

const base = {
  eventoId: "7e570000-0000-7000-8000-000000000001",
  expectativaPublico: "10",
  pessoasNaFila: "",
  atualizadoEm: "2026-12-07T12:00:00.000Z",
  vagasTreinadorInformado: "1",
};

describe("vagas de treinador no texto do formulário", () => {
  it.each(["12.000", "1.000", "1e2", "0x10", "2,5"])("recusa %j", (texto) => {
    expect(lerVagasTreinador(texto)).toEqual({ ok: false });
    const leitura = salvarDadosDoEventoSchema.safeParse({ ...base, vagasTreinador: texto });
    expect(leitura.success).toBe(false);
    if (!leitura.success) {
      expect(leitura.error.issues.some((issue) => issue.message === MENSAGEM_VAGAS_TREINADOR)).toBe(true);
    }
  });

  it("aceita 12 com espaços e vazio vira nulo", () => {
    expect(lerVagasTreinador(" 12 ")).toEqual({ ok: true, valor: 12 });
    expect(lerVagasTreinador("")).toEqual({ ok: true, valor: null });
    expect(lerVagasTreinador(null)).toEqual({ ok: true, valor: null });
    const leitura = salvarDadosDoEventoSchema.safeParse({ ...base, vagasTreinador: " 12 " });
    expect(leitura.success).toBe(true);
    if (leitura.success) expect(leitura.data.vagasTreinador).toBe(12);
  });
});
