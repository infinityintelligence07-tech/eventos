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
    const leitura = await nascimentoEFotoDoStaff(async () => {
      throw new Error(sentinela);
    }, new Set(["fotos.exemplo.test"]));
    expect(leitura).toEqual({ situacao: "INDISPONIVEL" });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain("1990-03-15");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("fotos.exemplo.test");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("0193a3f0");
    expect(JSON.stringify(warn.mock.calls)).not.toContain(sentinela);
  });
});
