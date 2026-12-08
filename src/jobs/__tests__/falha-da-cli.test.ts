import { afterEach, describe, expect, it, vi } from "vitest";

import { logger } from "@/core/logging";

import { registrarFalhaDaCliDeColaboradores } from "../cli-sincronizar-colaboradores";
import { registrarFalhaDaCliDeTurmas } from "../cli-sincronizar-turmas";

function erroDaRodada(): Error {
  const causa = Object.assign(new Error("permission denied for fulano.teste@exemplo.invalid"), {
    code: "42501",
    detail: "Failing row contains (fulano.teste@exemplo.invalid).",
    hint: "Grant to fulano.teste@exemplo.invalid",
    where: "PL/pgSQL fulano.teste@exemplo.invalid",
    table: "evento",
    column: "nome",
    constraint: "evento_nome_check",
  });
  const externo = new Error("Failed query: fulano.teste@exemplo.invalid");
  externo.name = "DrizzleQueryError";
  externo.cause = causa;
  return externo;
}

describe("CLI quando a rodada inteira lança", () => {
  const saida: string[] = [];
  let stderr: ReturnType<typeof vi.spyOn> | undefined;
  const espias: ReturnType<typeof vi.spyOn>[] = [];

  afterEach(() => {
    for (const espia of espias) espia.mockRestore();
    espias.length = 0;
    stderr?.mockRestore();
    saida.length = 0;
  });

  it("não leva message, detail, hint nem where; o nome e o código aparecem", () => {
    const codigoDeSaida = process.exitCode;
    for (const nivel of ["debug", "error", "fatal", "info", "warn"] as const) {
      espias.push(vi.spyOn(logger, nivel).mockImplementation(() => undefined));
    }
    stderr = vi.spyOn(process.stderr, "write").mockImplementation((trecho) => {
      saida.push(String(trecho));
      return true;
    });
    registrarFalhaDaCliDeColaboradores(erroDaRodada());
    registrarFalhaDaCliDeTurmas(erroDaRodada());
    const texto = JSON.stringify({ log: espias.flatMap((espia) => espia.mock.calls), stderr: saida });
    expect(texto).not.toContain("fulano.teste@exemplo.invalid");
    expect(texto).toContain("DrizzleQueryError");
    expect(texto).toContain("42501");
    expect(texto).toContain("evento_nome_check");
    expect(texto).toContain("evento");
    expect(texto).toContain("nome");
    expect(process.exitCode).toBe(1);
    process.exitCode = codigoDeSaida;
  });
});
