import { describe, expect, it } from "vitest";

import { veAVisaoDaAgencia } from "../visao-da-agencia";

describe("quem vê a tela da agência", () => {
  it("só quem está na lista, pelo id do usuário", () => {
    expect(veAVisaoDaAgencia({ usuarioId: "01a1c1a0-fdd0-71c5-8c6f-f2b2d15bb328", origem: "SESSAO" })).toBe(true);
    expect(veAVisaoDaAgencia({ usuarioId: "01a1c56f-90d7-749a-8f5f-6eebb72c75b6", origem: "SESSAO" })).toBe(true);
    expect(veAVisaoDaAgencia({ usuarioId: "de300000-0000-7000-8000-000000000001", origem: "SESSAO" })).toBe(false);
    // A demo é pública: nunca vê.
    expect(veAVisaoDaAgencia({ usuarioId: "de300000-0000-7000-8000-000000000001", origem: "DEMO" })).toBe(false);
  });

  it("no Entrar como (local e ambiente de teste) qualquer ator vê, para conferir a tela", () => {
    expect(veAVisaoDaAgencia({ usuarioId: "de300000-0000-7000-8000-000000000001", origem: "LOCAL" })).toBe(true);
  });
});
