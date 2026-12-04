import { describe, expect, it } from "vitest";

import { textoDoDescontoDoApoio } from "../desconto-do-staff";

describe("aviso do desconto de Staff nas telas", () => {
  it("cita só as funções que descontaram, com número em pt-BR e o piso zero", () => {
    expect(textoDoDescontoDoApoio(1, ["DJ", "Fotógrafo"])).toBe(
      "Descontou 1 pessoa já escalada como DJ e Fotógrafo. A sugestão não fica abaixo de 0.",
    );
    expect(textoDoDescontoDoApoio(1000, ["DJ"])).toBe("Descontou 1.000 pessoas já escaladas como DJ. A sugestão não fica abaixo de 0.");
  });

  it("não avisa quando ninguém entrou no desconto", () => {
    expect(textoDoDescontoDoApoio(0, ["DJ"])).toBeNull();
    expect(textoDoDescontoDoApoio(2, [])).toBeNull();
  });
});
