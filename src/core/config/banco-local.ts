import { parse } from "pg-connection-string";

import { apontaParaLocalhost, HOSTS_LOCAIS, PARAMETROS_QUE_DESVIAM } from "./leitura";

// Fora de index.ts de propósito: o pg-connection-string referencia `fs` e não compila no runtime edge,
// onde o instrumentation.ts importa a configuração.

export type BancoLocal = { host: string; porta: number };

type UrlLida = { host: string; porta: number };

/**
 * A URL como o driver (pg) vai usá-la, pelo mesmo parser do pg (pg-connection-string). Nulo = inválida, com mais de
 * um host ou com host, hostaddr ou options (desviam o servidor ou trocam o papel: `options=-c role=…`).
 */
function lerSemDesvio(url: string): UrlLida | null {
  try {
    if ([...new URL(url).searchParams.keys()].some((nome) => PARAMETROS_QUE_DESVIAM.has(nome.toLowerCase()))) return null;
  } catch {
    return null;
  }

  let lida: ReturnType<typeof parse>;
  try {
    lida = parse(url);
  } catch {
    return null;
  }
  if (lida.options || (lida as { hostaddr?: unknown }).hostaddr) return null;
  if (!lida.host || lida.host.includes(",")) return null;

  const porta = lida.port ? Number(lida.port) : 5432;
  if (!Number.isInteger(porta) || porta <= 0 || porta > 65535) return null;
  return { host: lida.host, porta };
}

/** O banco que o driver vai usar de fato, se for local. Nulo = remoto, URL inválida ou com host, hostaddr ou options. */
export function bancoLocalDaUrl(url: string): BancoLocal | null {
  if (!apontaParaLocalhost(url)) return null;
  const lida = lerSemDesvio(url);
  if (!lida || !HOSTS_LOCAIS.has(lida.host)) return null;
  return lida;
}

export function bancoLocal(url: string): boolean {
  return bancoLocalDaUrl(url) !== null;
}

/** Host que o driver vai usar (nulo = URL inválida ou com desvio). */
export function hostDaUrl(url: string): string | null {
  return lerSemDesvio(url)?.host.toLowerCase() ?? null;
}

/** URL sem desvio (host, hostaddr, options, vários hosts), local ou remota. */
export function urlSemDesvio(url: string): boolean {
  return lerSemDesvio(url) !== null;
}

export type ConexaoSemDesvio = { host: string; porta: number; usuario: string; banco: string };

/**
 * A conexão que o driver abre, sem host, hostaddr, options nem vários hosts.
 * Host sem diferença de maiúsculas e sem um ponto final (o DNS resolve igual). Porta omitida vale 5432. Nulo = URL inválida ou com desvio.
 */
export function conexaoSemDesvio(url: string): ConexaoSemDesvio | null {
  if (!lerSemDesvio(url)) return null;
  let lida: ReturnType<typeof parse>;
  try {
    lida = parse(url);
  } catch {
    return null;
  }
  const host = (lida.host ?? "").replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase();
  const porta = lida.port ? Number(lida.port) : 5432;
  if (!host || !Number.isInteger(porta)) return null;
  return { host, porta, usuario: lida.user ?? "", banco: lida.database ?? "" };
}
