import { describe, expect, it } from "vitest";

import { escalaDoEixo } from "../eixo";

describe("eixo do gráfico de custos", () => {
  it("sem custo não há eixo", () => {
    expect(escalaDoEixo(0)).toEqual({ topo: 0, marcas: [0] });
  });

  it("até quatro passos redondos acima do maior mês (valores em centavos)", () => {
    // R$ 6.144 → passos de R$ 2 mil até R$ 8 mil.
    expect(escalaDoEixo(614_400)).toEqual({ topo: 800_000, marcas: [0, 200_000, 400_000, 600_000, 800_000] });
    // R$ 52.500 → passos de R$ 20 mil até R$ 60 mil.
    expect(escalaDoEixo(5_250_000)).toEqual({ topo: 6_000_000, marcas: [0, 2_000_000, 4_000_000, 6_000_000] });
    // Valor exato num passo não ganha uma linha a mais.
    expect(escalaDoEixo(4_000_000).topo).toBe(4_000_000);
    expect(escalaDoEixo(50).marcas).toEqual([0, 100]);
  });
});
