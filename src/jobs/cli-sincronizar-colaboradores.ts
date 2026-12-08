// npm run sync:colaboradores
// Roda a sincronização dos colaboradores do IAM Control uma vez, sem a fila, e registra o resumo no log.
// A escrita é a chamada eventos.sincronizar_colaborador no pool do worker. Sem SQL próprio em core.* nem em pessoa_*.
import path from "node:path";
import { pathToFileURL } from "node:url";

import { worker } from "@/core/db/client";
import { conferirPapelNoBootDoWorker } from "@/core/db/papel-da-sessao";
import { logger } from "@/core/logging";

import { registroDaFalha } from "./falha-do-erro";
import { executarSincronizacaoDeColaboradores } from "./sincronizar-colaboradores-job";

export function registrarFalhaDaCliDeColaboradores(cause: unknown): void {
  logger.error(registroDaFalha(cause), "sincronização de colaboradores falhou");
  process.exitCode = 1;
}

async function principal(): Promise<void> {
  try {
    await conferirPapelNoBootDoWorker();
    await executarSincronizacaoDeColaboradores();
  } catch (cause: unknown) {
    registrarFalhaDaCliDeColaboradores(cause);
  } finally {
    await worker.pool.end();
  }
}

function executadoDireto(): boolean {
  const entrada = process.argv[1];
  if (!entrada) return false;
  return import.meta.url === pathToFileURL(path.resolve(entrada)).href;
}

if (executadoDireto()) await principal();
