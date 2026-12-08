import { describe, expect, it, vi } from "vitest";

import { executarComUmaNovaTentativa, TentativaEsgotadaError } from "../nova-tentativa";

function erro(codigo: string, mensagem = "falha"): Error {
  const causa = Object.assign(new Error(mensagem), { code: codigo });
  const externo = new Error("Failed query");
  externo.cause = causa;
  return externo;
}

describe("executarComUmaNovaTentativa", () => {
  it.each(["40P01", "55P03"] as const)("%s ganha uma tentativa e depois sobe sem a mensagem do banco", async (codigo) => {
    const trabalho = vi.fn()
      .mockRejectedValueOnce(erro(codigo, "email segredo@exemplo.test"))
      .mockResolvedValueOnce("ok");
    await expect(executarComUmaNovaTentativa(trabalho)).resolves.toBe("ok");
    expect(trabalho).toHaveBeenCalledTimes(2);

    const duas = vi.fn().mockRejectedValue(erro(codigo, "email segredo@exemplo.test"));
    await expect(executarComUmaNovaTentativa(duas)).rejects.toBeInstanceOf(TentativaEsgotadaError);
    await expect(executarComUmaNovaTentativa(duas)).rejects.toThrow(new RegExp(codigo));
    try {
      await executarComUmaNovaTentativa(duas);
    } catch (erroSubido: unknown) {
      expect(erroSubido instanceof Error ? erroSubido.message : "").not.toContain("segredo@exemplo.test");
    }
    expect(duas).toHaveBeenCalledTimes(6);
  });

  it("23505 não ganha nova tentativa", async () => {
    const trabalho = vi.fn().mockRejectedValue(erro("23505", "unique"));
    await expect(executarComUmaNovaTentativa(trabalho)).rejects.toThrow("Failed query");
    expect(trabalho).toHaveBeenCalledTimes(1);
  });
});
