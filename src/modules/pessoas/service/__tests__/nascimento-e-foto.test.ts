import { beforeEach, describe, expect, it, vi } from "vitest";

import { logger } from "@/core/logging";

import { nascimentoEFotoDoStaff } from "../nascimento-e-foto";

describe("nascimento e foto indisponíveis", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("erro da função não derruba a leitura e o log não leva data, foto nem o id", async () => {
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    const sentinela = "1990-03-15 https://fotos.exemplo.test/ana.jpg 0193a3f0-0000-7000-8000-0000000000aa";
    const erro = new Error(sentinela) as Error & { cause?: unknown };
    erro.cause = { code: "42501", message: sentinela };
    const leitura = await nascimentoEFotoDoStaff(async () => {
      throw erro;
    }, new Set(["fotos.exemplo.test"]));
    expect(leitura).toEqual({ situacao: "INDISPONIVEL" });
    expect(warn).toHaveBeenCalledTimes(1);
    const registrado = JSON.stringify(warn.mock.calls);
    expect(registrado).toContain("42501");
    expect(registrado).not.toContain("1990-03-15");
    expect(registrado).not.toContain("fotos.exemplo.test");
    expect(registrado).not.toContain("0193a3f0");
    expect(registrado).not.toContain(sentinela);
  });
});
