import { Client } from "pg";

import { logger } from "@/core/logging";

import {
  decidirPapel,
  emProducaoDeVerdade,
  entradaDoProcesso,
  permitirPostgresAte2b,
  registroDoAviso,
  urlsDoBanco,
  type UrlPronta,
  type VariavelDeBanco,
} from "./urls";

// Sobe a configuração das URLs e, em produção, lê session_user de cada pool antes de servir.
// O erro não leva URL, senha nem host. A mensagem do driver também não: ela costuma repetir o host.

export async function subirBanco(): Promise<void> {
  const entrada = entradaDoProcesso();
  const urls = urlsDoBanco(entrada);
  if (!emProducaoDeVerdade(entrada)) return;
  const permitir = permitirPostgresAte2b(entrada);
  const alvos: UrlPronta[] = [urls.geral];
  if (urls.leitura) alvos.push(urls.leitura);
  if (urls.escrita) alvos.push(urls.escrita);
  if (urls.worker) alvos.push(urls.worker);
  for (const alvo of alvos) {
    await conferirUm(alvo, permitir);
  }
}

async function conferirUm(alvo: UrlPronta, permitirPostgres: boolean): Promise<void> {
  let sessionUser: string;
  try {
    sessionUser = await sessionUserDa(alvo.url);
  } catch {
    logger.error({ componente: "banco", variavel: alvo.variavel }, "falha ao ler o session_user");
    throw new Error(`Não foi possível confirmar o session_user de ${alvo.variavel}.`);
  }
  const decisao = decidirPapel({ variavel: alvo.variavel, sessionUser, emProducao: true, permitirPostgres });
  if (decisao.tipo === "aceitar") return;
  if (decisao.tipo === "avisar") {
    logger.warn(registroDoAviso(decisao.variavel, decisao.sessionUser), "papel postgres permitido só até a etapa 2b");
    return;
  }
  throw new Error(decisao.motivo);
}

async function sessionUserDa(url: string): Promise<string> {
  const cliente = new Client({ connectionString: url });
  await cliente.connect();
  try {
    const resultado = await cliente.query<{ papel: string }>("select session_user::text as papel");
    const papel = resultado.rows[0]?.papel;
    if (!papel) throw new Error("session_user vazio");
    return papel;
  } finally {
    await cliente.end();
  }
}

export type { VariavelDeBanco };
