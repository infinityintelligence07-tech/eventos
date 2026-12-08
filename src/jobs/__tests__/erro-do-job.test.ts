import { readFileSync } from "node:fs";
import path from "node:path";

import { serializeError } from "serialize-error";
import { describe, expect, it } from "vitest";

import { executarHandlerDoJob, FalhaDoJobError } from "../falha-do-erro";

const EMAIL = "fulano.teste@exemplo.invalid";

function textoDoErro(erro: unknown): string {
  const partes: unknown[] = [];
  const vistos = new Set<unknown>();
  let atual: unknown = erro;
  while (atual && typeof atual === "object" && !vistos.has(atual)) {
    vistos.add(atual);
    if (atual instanceof Error) {
      const { message, name, stack, cause } = atual;
      partes.push({ ...atual, message, name, stack, cause });
      atual = cause;
    } else {
      partes.push(atual);
      break;
    }
  }
  return JSON.stringify(partes);
}

function causaComEmail(): Error {
  const causa = Object.assign(new Error(`invalid input syntax: ${EMAIL}`), {
    code: "22P02",
    detail: `invalid input syntax for type uuid: "${EMAIL}"`,
    params: [EMAIL, "nao-e-uuid"],
    hint: EMAIL,
    where: `PL/pgSQL ${EMAIL}`,
    constraint: "usuario_email_unique",
    table: "usuario",
    column: "email",
  });
  const externo = new Error(`Failed query: ${EMAIL}`);
  externo.cause = causa;
  Object.assign(externo, { detail: `detail ${EMAIL}`, params: [EMAIL] });
  return externo;
}

describe("erro sanitizado do job", () => {
  it("os dois handlers passam pelo erro sanitizado", () => {
    const colaboradores = readFileSync(path.resolve(import.meta.dirname, "../sincronizar-colaboradores-job.ts"), "utf8");
    const turmas = readFileSync(path.resolve(import.meta.dirname, "../sincronizar-turmas-job.ts"), "utf8");
    expect(colaboradores).toContain("executarHandlerDoJob");
    expect(turmas).toContain("executarHandlerDoJob");
  });

  it("o handler lança sem o e-mail e o trabalho falha", async () => {
    const lancado = await executarHandlerDoJob(async () => {
      throw causaComEmail();
    }).then(
      () => undefined,
      (erro: unknown) => erro,
    );
    expect(lancado).toBeInstanceOf(FalhaDoJobError);
    const serializado = JSON.stringify(serializeError(lancado));
    expect(serializado).not.toContain(EMAIL);
    expect(serializado).not.toContain("nao-e-uuid");
    expect(serializado).not.toContain("Failed query");
    expect(serializado).not.toContain("invalid input syntax for type");
    expect(serializado).toContain("22P02");
    expect(serializado).toContain("usuario_email_unique");
    expect(lancado).not.toHaveProperty("cause");
    expect(lancado).not.toHaveProperty("detail");
    expect(lancado).not.toHaveProperty("params");
    const texto = textoDoErro(lancado);
    expect(texto).not.toContain(EMAIL);
  });
});
