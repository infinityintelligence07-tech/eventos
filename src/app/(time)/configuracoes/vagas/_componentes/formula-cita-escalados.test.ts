import { describe, expect, it } from "vitest";

import { formulaCitaEscalados } from "@/modules/escala";

import { formulaCitaEscaladosNaTela } from "./formula-cita-escalados";

describe("aviso da fórmula personalizada de Staff", () => {
  it.each(["2 * STAFF_LIDER", "2 * STAFF_LIDER - escalados_DJ", "escalados_PALCO", "escalados_d", "ceil("])(
    "a tela concorda com o domínio em %j",
    (formula) => {
      expect(formulaCitaEscaladosNaTela(formula)).toBe(formulaCitaEscalados(formula));
    },
  );
});
