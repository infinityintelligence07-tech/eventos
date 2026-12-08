import { conexaoSemDesvio, type ConexaoSemDesvio } from "@/core/config/banco-local";
import { lerConfigDeEscrita } from "@/core/config/escrita";
import { faseDeBuildDoNext, HOSTS_LOCAIS, type Config, lerConfig } from "@/core/config/leitura";

// Único lugar que lê DATABASE_URL, DATABASE_URL_LEITURA, DATABASE_URL_ESCRITA e WORKER_DATABASE_URL
// para abrir conexão. Cada uma passa por conexaoSemDesvio (recusa host, hostaddr, options e multi-host).
// A mensagem de erro não leva URL, senha nem host.

export const PAPEL_DE_LEITURA = "app_eventos_leitura";
export const PAPEL_DE_ESCRITA = "app_eventos";
export const PAPEL_DO_WORKER = "app_eventos_worker";

export const VARIAVEIS_DE_BANCO = ["DATABASE_URL", "DATABASE_URL_LEITURA", "DATABASE_URL_ESCRITA", "WORKER_DATABASE_URL"] as const;
export type VariavelDeBanco = (typeof VARIAVEIS_DE_BANCO)[number];

const HOSTS_DA_PRODUCAO = [".supabase.co", ".supabase.com", ".supabase.net"];
const PAPEIS_PROIBIDOS = new Set(["supabase_admin", "service_role"]);

export type EntradaDasUrls = {
  NODE_ENV: Config["NODE_ENV"];
  EVENTOS_MODO?: Config["EVENTOS_MODO"];
  EVENTOS_PROCESSO?: Config["EVENTOS_PROCESSO"];
  EVENTOS_ESCRITA?: "producao";
  DATABASE_URL: string;
  DATABASE_URL_LEITURA?: string;
  DATABASE_URL_ESCRITA?: string;
  WORKER_DATABASE_URL?: string;
  PERMITIR_POSTGRES_ATE_2B?: string;
  /** Verdadeiro só durante o next build, para o módulo carregar sem a variável de leitura. */
  faseDeBuild?: boolean;
};

export type ModoDasUrls = "LOCAL" | "TESTE" | "PRODUCAO" | "DEMO" | "DESENVOLVIMENTO";

export type UrlPronta = { variavel: VariavelDeBanco; url: string; usuario: string; host: string; porta: number };

export type UrlsProntas = {
  geral: UrlPronta;
  leitura?: UrlPronta;
  escrita?: UrlPronta;
  worker?: UrlPronta;
};

export type ProblemaDeUrl = { variavel: VariavelDeBanco; motivo: string };

export type DecisaoDoPapel =
  | { tipo: "aceitar" }
  | { tipo: "avisar"; variavel: VariavelDeBanco; sessionUser: string }
  | { tipo: "recusar"; motivo: string };

const CHAVES: Record<VariavelDeBanco, keyof EntradaDasUrls> = {
  DATABASE_URL: "DATABASE_URL",
  DATABASE_URL_LEITURA: "DATABASE_URL_LEITURA",
  DATABASE_URL_ESCRITA: "DATABASE_URL_ESCRITA",
  WORKER_DATABASE_URL: "WORKER_DATABASE_URL",
};

export function modoDasUrls(entrada: EntradaDasUrls): ModoDasUrls {
  if (entrada.EVENTOS_MODO === "local") return "LOCAL";
  if (entrada.EVENTOS_MODO === "teste") return "TESTE";
  if (entrada.EVENTOS_MODO === "demo") return "DEMO";
  if (entrada.NODE_ENV === "production") return "PRODUCAO";
  return "DESENVOLVIMENTO";
}

/** Produção de verdade: nem local, nem teste, nem demo. É onde o papel postgres pode virar aviso. */
export function emProducaoDeVerdade(entrada: Pick<EntradaDasUrls, "NODE_ENV" | "EVENTOS_MODO">): boolean {
  return entrada.NODE_ENV === "production" && entrada.EVENTOS_MODO !== "local" && entrada.EVENTOS_MODO !== "teste" && entrada.EVENTOS_MODO !== "demo";
}

/** A env só relaxa em produção. Fora dela, ou sem o valor "1", o padrão é exigir o papel. */
export function permitirPostgresAte2b(entrada: Pick<EntradaDasUrls, "NODE_ENV" | "EVENTOS_MODO" | "PERMITIR_POSTGRES_ATE_2B">): boolean {
  return entrada.PERMITIR_POSTGRES_ATE_2B === "1" && emProducaoDeVerdade(entrada);
}

/** O worker não lê tela. O next build e o vitest também não exigem a variável na carga do módulo. */
export function leituraEhObrigatoria(entrada: EntradaDasUrls): boolean {
  if (entrada.EVENTOS_PROCESSO === "worker") return false;
  if (entrada.NODE_ENV === "test") return false;
  if (entrada.faseDeBuild) return false;
  return true;
}

export function entradaDoProcesso(): EntradaDasUrls {
  const leitura = lerConfig();
  const escrita = lerConfigDeEscrita();
  return {
    NODE_ENV: leitura.NODE_ENV,
    EVENTOS_MODO: leitura.EVENTOS_MODO,
    EVENTOS_PROCESSO: leitura.EVENTOS_PROCESSO,
    EVENTOS_ESCRITA: escrita.EVENTOS_ESCRITA,
    DATABASE_URL: leitura.DATABASE_URL,
    DATABASE_URL_LEITURA: leitura.DATABASE_URL_LEITURA,
    DATABASE_URL_ESCRITA: escrita.DATABASE_URL_ESCRITA,
    WORKER_DATABASE_URL: leitura.WORKER_DATABASE_URL,
    PERMITIR_POSTGRES_ATE_2B: leitura.PERMITIR_POSTGRES_ATE_2B,
    faseDeBuild: faseDeBuildDoNext(),
  };
}

export function papelBase(sessionUser: string): string {
  const limpo = sessionUser.trim().toLowerCase();
  const ponto = limpo.indexOf(".");
  return ponto === -1 ? limpo : limpo.slice(0, ponto);
}

/** host + porta + usuário, já normalizados. Senha não entra: o papel é o usuário. */
export function identidadeDaUrl(conexao: ConexaoSemDesvio): string {
  return [conexao.usuario.toLowerCase(), conexao.host, String(conexao.porta)].join("\0");
}

function hostDeLoopback(host: string): boolean {
  return HOSTS_LOCAIS.has(host) || HOSTS_LOCAIS.has(`[${host}]`);
}

/** Nome interno do EasyPanel: começa por letra, sem ponto e sem ":". eventos-teste-db cabe. IP numérico não. */
const NOME_INTERNO_DE_TESTE = /^[a-z][a-z0-9_-]*$/i;

type ClasseDeHostDeTeste = "permitido" | "dois-pontos" | "forma";

/**
 * Modo teste: loopback, ou nome interno que começa por letra.
 * O ":" fica numa classe própria. O teste do IPv6 exige essa mensagem: tirar a checagem muda o resultado do teste.
 */
function classificarHostDeTeste(host: string): ClasseDeHostDeTeste {
  if (hostDeLoopback(host)) return "permitido";
  if (host.includes(":")) return "dois-pontos";
  if (NOME_INTERNO_DE_TESTE.test(host)) return "permitido";
  return "forma";
}

function hostDoSupabase(host: string): boolean {
  return HOSTS_DA_PRODUCAO.some((sufixo) => host.endsWith(sufixo));
}

function motivoDoDesvio(variavel: VariavelDeBanco): string {
  return `${variavel} inválida ou com host, hostaddr ou options (desviam o servidor ou o papel).`;
}

/**
 * Primeiro problema, ou nulo. Não inclui o valor da URL, o host nem a senha.
 * LOCAL: tudo em loopback. TESTE: loopback ou nome interno que começa por letra, e sem escrita. PRODUCAO: nada em loopback e URLs distintas.
 */
export function primeiroProblema(entrada: EntradaDasUrls): ProblemaDeUrl | null {
  const modo = modoDasUrls(entrada);
  if (modo === "TESTE" && entrada.DATABASE_URL_ESCRITA) {
    return { variavel: "DATABASE_URL_ESCRITA", motivo: "O ambiente de teste não pode ter DATABASE_URL_ESCRITA (a conexão de escrita da produção)." };
  }
  if (leituraEhObrigatoria(entrada) && !entrada.DATABASE_URL_LEITURA) {
    return { variavel: "DATABASE_URL_LEITURA", motivo: "DATABASE_URL_LEITURA é obrigatória no processo web." };
  }

  const prontas: UrlPronta[] = [];
  for (const variavel of VARIAVEIS_DE_BANCO) {
    const valor = entrada[CHAVES[variavel]];
    if (typeof valor !== "string" || valor.length === 0) continue;
    const conexao = conexaoSemDesvio(valor);
    if (!conexao) return { variavel, motivo: motivoDoDesvio(variavel) };
    if (modo === "LOCAL" && !hostDeLoopback(conexao.host)) {
      return { variavel, motivo: `${variavel} no modo local precisa apontar para loopback.` };
    }
    if (modo === "TESTE") {
      const classe = classificarHostDeTeste(conexao.host);
      if (classe !== "permitido") {
        if (hostDoSupabase(conexao.host)) {
          return { variavel, motivo: `O ambiente de teste precisa de um banco próprio: ${variavel} aponta para o Supabase, onde está a produção.` };
        }
        if (classe === "dois-pontos") {
          return { variavel, motivo: `O ambiente de teste precisa de um banco próprio: ${variavel} só aceita loopback ou nome interno que começa por letra, sem ponto e sem ":".` };
        }
        return { variavel, motivo: `O ambiente de teste precisa de um banco próprio: ${variavel} só aceita loopback ou nome interno que começa por letra, sem ponto.` };
      }
    }
    if ((modo === "PRODUCAO" || (modo === "DEMO" && entrada.NODE_ENV === "production")) && hostDeLoopback(conexao.host)) {
      return { variavel, motivo: `${variavel} no modo produção não pode apontar para loopback.` };
    }
    prontas.push({ variavel, url: valor, usuario: conexao.usuario, host: conexao.host, porta: conexao.porta });
  }

  if (modo === "PRODUCAO" || (modo === "DEMO" && entrada.NODE_ENV === "production")) {
    const vistas = new Map<string, VariavelDeBanco>();
    for (const pronta of prontas) {
      const chave = identidadeDaUrl({ host: pronta.host, porta: pronta.porta, usuario: pronta.usuario, banco: "" });
      const anterior = vistas.get(chave);
      if (anterior) {
        return { variavel: pronta.variavel, motivo: `${pronta.variavel} não pode ser a mesma conexão de ${anterior}.` };
      }
      vistas.set(chave, pronta.variavel);
    }
  }
  return null;
}

export function urlsDoBanco(entrada: EntradaDasUrls): UrlsProntas {
  const problema = primeiroProblema(entrada);
  if (problema) throw new Error(problema.motivo);
  const saida: UrlsProntas = { geral: urlPronta("DATABASE_URL", entrada.DATABASE_URL) };
  if (entrada.DATABASE_URL_LEITURA) saida.leitura = urlPronta("DATABASE_URL_LEITURA", entrada.DATABASE_URL_LEITURA);
  if (entrada.DATABASE_URL_ESCRITA) saida.escrita = urlPronta("DATABASE_URL_ESCRITA", entrada.DATABASE_URL_ESCRITA);
  if (entrada.WORKER_DATABASE_URL) saida.worker = urlPronta("WORKER_DATABASE_URL", entrada.WORKER_DATABASE_URL);
  return saida;
}

function urlPronta(variavel: VariavelDeBanco, url: string): UrlPronta {
  const conexao = conexaoSemDesvio(url);
  if (!conexao) throw new Error(motivoDoDesvio(variavel));
  return { variavel, url, usuario: conexao.usuario, host: conexao.host, porta: conexao.porta };
}

/**
 * Papel lido de session_user. _LEITURA e _ESCRITA são sempre estritos.
 * postgres na DATABASE_URL ou na WORKER_DATABASE_URL só avisa em produção com a env; no resto, recusa.
 */
export function decidirPapel(args: { variavel: VariavelDeBanco; sessionUser: string; emProducao: boolean; permitirPostgres: boolean }): DecisaoDoPapel {
  const base = papelBase(args.sessionUser);
  if (args.variavel === "DATABASE_URL_LEITURA") {
    if (base === PAPEL_DE_LEITURA) return { tipo: "aceitar" };
    return { tipo: "recusar", motivo: `DATABASE_URL_LEITURA está no papel ${base}; o esperado é ${PAPEL_DE_LEITURA}.` };
  }
  if (args.variavel === "DATABASE_URL_ESCRITA") {
    if (base === PAPEL_DE_ESCRITA) return { tipo: "aceitar" };
    return { tipo: "recusar", motivo: `DATABASE_URL_ESCRITA está no papel ${base}; o esperado é ${PAPEL_DE_ESCRITA}.` };
  }
  if (base === "postgres") {
    if (args.emProducao && args.permitirPostgres) return { tipo: "avisar", variavel: args.variavel, sessionUser: "postgres" };
    return { tipo: "recusar", motivo: `${args.variavel} está no papel postgres.` };
  }
  if (PAPEIS_PROIBIDOS.has(base) || base.length === 0) {
    return { tipo: "recusar", motivo: `${args.variavel} está num papel proibido.` };
  }
  if (args.variavel === "WORKER_DATABASE_URL" && base !== PAPEL_DO_WORKER) {
    return { tipo: "recusar", motivo: `WORKER_DATABASE_URL está no papel ${base}; o esperado é ${PAPEL_DO_WORKER}.` };
  }
  return { tipo: "aceitar" };
}

/** O que vai para o log do aviso. Só o nome da variável e o session_user. */
export function registroDoAviso(variavel: VariavelDeBanco, sessionUser: string): { componente: "banco"; variavel: VariavelDeBanco; session_user: string } {
  return { componente: "banco", variavel, session_user: sessionUser };
}
