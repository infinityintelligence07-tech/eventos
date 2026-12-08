import { lerConfig } from "@/core/config/leitura";
import { logger } from "@/core/logging";

// Checagem de session_user no boot (uma consulta por pool, nunca por requisição).
// Provisório: quando o PR #70 entrar na main, esta decisão sai e urls.ts assume, com a flag ligada.
// PERMITIR_POSTGRES_ATE_2B=1 só em produção de verdade (NODE_ENV=production e EVENTOS_MODO fora de
// local, teste e demo) transforma o papel postgres na DATABASE_URL e na WORKER_DATABASE_URL em aviso.
// DATABASE_URL_LEITURA e DATABASE_URL_ESCRITA nunca avisam. Fora de produção a flag não muda nada.

export const PAPEL_DA_LEITURA = "app_eventos_leitura";
export const PAPEL_DA_ESCRITA = "app_eventos";
export const PAPEL_DO_WORKER = "app_eventos_worker";
/** Único papel que a flag alivia. Trocar isto quebra o teste parametrizado. */
export const PAPEL_ALIVIADO = "postgres";

export const VARIAVEIS_DE_PAPEL = ["DATABASE_URL", "DATABASE_URL_LEITURA", "DATABASE_URL_ESCRITA", "WORKER_DATABASE_URL"] as const;
export type VariavelDePapel = (typeof VARIAVEIS_DE_PAPEL)[number];

const VARIAVEIS_ALIVIADAS = new Set<VariavelDePapel>(["DATABASE_URL", "WORKER_DATABASE_URL"]);

export type ModoDaChecagem = "PRODUCAO" | "LOCAL" | "TESTE" | "DEMO" | "DESENVOLVIMENTO";

export type RegistroDoAviso = { variavel: VariavelDePapel; session_user: string };

export type DecisaoDoPapel =
  | { acao: "seguir" }
  | { acao: "avisar"; mensagem: string; registro?: RegistroDoAviso }
  | { acao: "recusar"; mensagem: string };

const CONSULTA_DO_PAPEL = "select session_user::text as papel";

type AmbienteDaFlag = { NODE_ENV: string; EVENTOS_MODO?: string; PERMITIR_POSTGRES_ATE_2B?: string };

/** Produção de verdade: nem local, nem teste, nem demo. É onde o papel postgres pode virar aviso. */
export function emProducaoDeVerdade(entrada: Pick<AmbienteDaFlag, "NODE_ENV" | "EVENTOS_MODO">): boolean {
  return entrada.NODE_ENV === "production" && entrada.EVENTOS_MODO !== "local" && entrada.EVENTOS_MODO !== "teste" && entrada.EVENTOS_MODO !== "demo";
}

/** A env só relaxa em produção. Fora dela, ou sem o valor "1", o padrão é exigir o papel. */
export function permitirPostgresAte2b(entrada: AmbienteDaFlag): boolean {
  return entrada.PERMITIR_POSTGRES_ATE_2B === "1" && emProducaoDeVerdade(entrada);
}

/** session_user do pooler pode vir com sufixo (`postgres.ref`). O papel é o trecho antes do ponto. */
export function papelBase(sessionUser: string): string {
  const limpo = sessionUser.trim().toLowerCase();
  const ponto = limpo.indexOf(".");
  return ponto === -1 ? limpo : limpo.slice(0, ponto);
}

function mensagemGenerica(esperado: string, encontrado: string | null): string {
  return `Papel da sessão inesperado: esperado ${esperado}, encontrado ${encontrado && encontrado.length > 0 ? encontrado : "nenhum"}.`;
}

/**
 * Padrão fail-closed: papel diferente do esperado recusa em produção.
 * A flag só alivia `postgres` na DATABASE_URL e na WORKER_DATABASE_URL, e só com modo PRODUCAO.
 * _LEITURA e _ESCRITA recusam postgres mesmo com a flag. Fora de produção, qualquer diferença só avisa.
 */
export function decidirPapelDaSessao(entrada: {
  modo: ModoDaChecagem;
  variavel: VariavelDePapel;
  esperado: string;
  encontrado: string | null;
  permitirPostgres: boolean;
}): DecisaoDoPapel {
  const encontrado = entrada.encontrado && entrada.encontrado.trim().length > 0 ? papelBase(entrada.encontrado) : null;
  if (encontrado === entrada.esperado) return { acao: "seguir" };

  const aliviaPostgres =
    entrada.modo === "PRODUCAO" &&
    entrada.permitirPostgres &&
    encontrado === PAPEL_ALIVIADO &&
    VARIAVEIS_ALIVIADAS.has(entrada.variavel);

  if (aliviaPostgres) {
    return {
      acao: "avisar",
      mensagem: `session_user ${PAPEL_ALIVIADO} em ${entrada.variavel}`,
      registro: { variavel: entrada.variavel, session_user: PAPEL_ALIVIADO },
    };
  }

  switch (entrada.modo) {
    case "PRODUCAO":
      return { acao: "recusar", mensagem: mensagemGenerica(entrada.esperado, encontrado) };
    case "LOCAL":
    case "TESTE":
    case "DEMO":
    case "DESENVOLVIMENTO":
      return { acao: "avisar", mensagem: mensagemGenerica(entrada.esperado, encontrado) };
    default: {
      const desconhecido: never = entrada.modo;
      throw new Error(`modo de checagem desconhecido: ${String(desconhecido)}`);
    }
  }
}

export function modoDaChecagem(): ModoDaChecagem {
  const config = lerConfig();
  if (config.EVENTOS_MODO === "local") return "LOCAL";
  if (config.EVENTOS_MODO === "teste") return "TESTE";
  if (config.EVENTOS_MODO === "demo") return "DEMO";
  if (emProducaoDeVerdade(config)) return "PRODUCAO";
  return "DESENVOLVIMENTO";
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
  if (decisao.registro) {
    logger.warn(
      { componente: "papel-da-sessao", variavel: decisao.registro.variavel, session_user: decisao.registro.session_user },
      decisao.mensagem,
    );
    return;
  }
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

export async function conferirPapelNoBoot(pool: PoolComConsulta, esperado: string, variavel: VariavelDePapel): Promise<void> {
  const config = lerConfig();
  const encontrado = await lerPapelDaSessao(pool);
  aplicarDecisaoDoPapel(
    decidirPapelDaSessao({
      modo: modoDaChecagem(),
      variavel,
      esperado,
      encontrado,
      permitirPostgres: permitirPostgresAte2b(config),
    }),
  );
}

/** Boot do processo worker (e da CLI que usa o mesmo pool). Uma consulta. */
export async function conferirPapelNoBootDoWorker(): Promise<void> {
  // Mesma exceção de leitura.ts: importar client.ts no topo puxa DATABASE_URL para o build do Next,
  // porque o boot da web importa as funções puras deste arquivo.
  const { worker } = await import("./client");
  const variavel = lerConfig().WORKER_DATABASE_URL ? "WORKER_DATABASE_URL" : "DATABASE_URL";
  await conferirPapelNoBoot(worker.pool, PAPEL_DO_WORKER, variavel);
}
