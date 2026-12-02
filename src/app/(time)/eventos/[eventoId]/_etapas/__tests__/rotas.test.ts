import { describe, expect, it } from "vitest";

import { etapaDaUrl, hrefDaEscalaDoEvento, hrefDaEtapa } from "../rotas";

describe("endereço da Escala do evento sem etapa", () => {
  const ID = "01a18456-277b-7b42-8d16-c3e4509275ec";

  it("vai para a primeira etapa aberta que é feita na tela de Escala", () => {
    expect(hrefDaEscalaDoEvento(ID, ["ESCALA_AVIAO", "ESCALA"])).toBe(`/eventos/${ID}/escala?etapa=escala-de-aviao`);
    expect(hrefDaEscalaDoEvento(ID, ["VAGAS"])).toBe(`/eventos/${ID}/escala?etapa=vagas`);
    expect(hrefDaEscalaDoEvento(ID, ["APROVACAO"])).toBe(`/eventos/${ID}/escala?etapa=aprovacao`);
  });

  it("pula as etapas de outras telas (Voos, Comunicação, Logística)", () => {
    expect(hrefDaEscalaDoEvento(ID, ["VOOS", "ESCALA"])).toBe(`/eventos/${ID}/escala?etapa=escala`);
    expect(hrefDaEscalaDoEvento(ID, ["COMUNICACAO", "VOOS"])).toBe(`/eventos/${ID}/escala?etapa=escala`);
  });

  it("sem etapa aberta (ou sem etapa atual), abre a Escala", () => {
    expect(hrefDaEscalaDoEvento(ID, [])).toBe(`/eventos/${ID}/escala?etapa=escala`);
    expect(hrefDaEscalaDoEvento(ID, [null])).toBe(`/eventos/${ID}/escala?etapa=escala`);
  });

  it("o destino é sempre uma etapa que a tela de Escala aceita (não redireciona de novo)", () => {
    for (const abertas of [["ESCALA_AVIAO"], ["VOOS"], [], ["APROVACAO_AVIAO", "LOGISTICA"]] as const) {
      const slug = new URL(hrefDaEscalaDoEvento(ID, abertas), "http://x").searchParams.get("etapa");
      expect(etapaDaUrl("escala", slug)).not.toBeNull();
    }
    expect(hrefDaEtapa(ID, "ESCALA")).toBe(`/eventos/${ID}/escala?etapa=escala`);
  });
});
