import { modoDeTeste, modoLocal } from "@/core/ambiente";
import { logger } from "@/core/logging";

// Checagem de session_user no boot (uma consulta por pool, nunca por requisição).
// Quando o PR #70 entrar na main, esta decisão passa para src/core/db/urls.ts e a flag de exigência é ligada aqui.

export const PAPEL_DA_LEITURA = "app_eventos_leitura";
export const PAPEL_DA_ESCRITA = "app_eventos";
export const PAPEL_DO_WORKER = "app_eventos_worker";

export type ModoDaChecagem = "PRODUCAO" | "LOCAL" | "TESTE";

export type DecisaoDoPapel =
  | { acao: "seguir" }
  | { acao: "avisar"; mensagem: string }
  | { acao: "recusar"; mensagem: string };

const CONSULTA_DO_PAPEL = "select session_user::text as papel";

/**
 * Pura: produção com papel diferente recusa a subida; local e teste só avisam.
 * A mensagem leva o papel esperado e o encontrado. Não recebe URL, senha nem host.
 */
export function decidirPapelDaSessao(entrada: {
  modo: ModoDaChecagem;
  esperado: string;
  encontrado: string | null;
}): DecisaoDoPapel {
  if (entrada.encontrado === entrada.esperado) return { acao: "seguir" };
  const encontrado = entrada.encontrado && entrada.encontrado.length > 0 ? entrada.encontrado : "nenhum";
  const mensagem = `Papel da sessão inesperado: esperado ${entrada.esperado}, encontrado ${encontrado}.`;
  if (entrada.modo === "PRODUCAO") return { acao: "recusar", mensagem };
  return { acao: "avisar", mensagem };
}

/** Local e teste avisam; o resto (produção, demo, dev sem modo) fecha. */
export function modoDaChecagem(): ModoDaChecagem {
  if (modoLocal()) return "LOCAL";
  if (modoDeTeste()) return "TESTE";
  return "PRODUCAO";
}

export class PapelDaSessaoError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "PapelDaSessaoError";
  }
}

export function aplicarDecisaoDoPapel(decisao: DecisaoDoPapel): void {
  if (decisao.acao === "seguir") return;
  if (decisao.acao === "recusar") throw new PapelDaSessaoError(decisao.mensagem);
  logger.warn({ componente: "papel-da-sessao" }, decisao.mensagem);
}

type PoolComConsulta = {
  query: (texto: string) => Promise<{ rows: { papel?: string | null }[] }>;
};

/** Uma consulta. Erro de conexão vira papel ausente: a mensagem não leva host nem senha. */
export async function lerPapelDaSessao(pool: PoolComConsulta): Promise<string | null> {
  try {
    const resultado = await pool.query(CONSULTA_DO_PAPEL);
    const papel = resultado.rows[0]?.papel;
    return typeof papel === "string" && papel.length > 0 ? papel : null;
  } catch {
    return null;
  }
}

async function conferir(pool: PoolComConsulta, esperado: string): Promise<void> {
  const encontrado = await lerPapelDaSessao(pool);
  aplicarDecisaoDoPapel(decidirPapelDaSessao({ modo: modoDaChecagem(), esperado, encontrado }));
}

/** Boot do processo worker (e da CLI que usa o mesmo pool). Uma consulta. */
export async function conferirPapelNoBootDoWorker(): Promise<void> {
  // Mesma exceção de leitura.ts: importar client.ts no topo puxa DATABASE_URL para o build do Next,
  // porque o boot da web importa as funções puras deste arquivo.
  const { worker } = await import("./client");
  await conferir(worker.pool, PAPEL_DO_WORKER);
}
