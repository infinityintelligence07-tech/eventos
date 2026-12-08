// npm run sync:turmas [-- --a-partir-de=2026-01-01] [-- --ate=2026-12-31]
// Roda a sincronização uma vez, sem a fila, e imprime o resumo.
import path from "node:path";
import { pathToFileURL } from "node:url";

import { pool, worker } from "@/core/db/client";
import { logger } from "@/core/logging";

import { registroDaFalha } from "./falha-do-erro";
import { executarSincronizacaoCom } from "./sincronizar-turmas-job";

function argumento(nome: string): string | undefined {
  return process.argv.find((arg) => arg.startsWith(`--${nome}=`))?.split("=")[1];
}

export function registrarFalhaDaCliDeTurmas(cause: unknown): void {
  logger.error(registroDaFalha(cause), "sincronização falhou");
  process.exitCode = 1;
}

async function principal(): Promise<void> {
  try {
    await executarSincronizacaoCom({ aPartirDe: argumento("a-partir-de"), ate: argumento("ate") });
  } catch (cause: unknown) {
    registrarFalhaDaCliDeTurmas(cause);
  } finally {
    if (worker.pool !== pool) await worker.pool.end();
    await pool.end();
  }
}

function executadoDireto(): boolean {
  const entrada = process.argv[1];
  if (!entrada) return false;
  return import.meta.url === pathToFileURL(path.resolve(entrada)).href;
}

if (executadoDireto()) await principal();
