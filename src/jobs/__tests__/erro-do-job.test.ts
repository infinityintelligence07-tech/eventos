import { readFileSync } from "node:fs";
import path from "node:path";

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
  const causa = Object.assign(new Error(`duplicate key ${EMAIL}`), {
    code: "23505",
    detail: `Key (email)=(${EMAIL}) already exists.`,
    hint: EMAIL,
    where: `plpgsql ${EMAIL}`,
    constraint: "usuario_email_unique",
    table: "usuario",
    column: "email",
  });
  const externo = new Error(`Failed query: ${EMAIL}`);
  externo.cause = causa;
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
    const texto = textoDoErro(lancado);
    expect(texto).not.toContain(EMAIL);
    expect(texto).toContain("23505");
    expect(texto).toContain("usuario_email_unique");
    expect(texto).not.toContain("Failed query");
    expect(texto).not.toContain("already exists");
  });
});
