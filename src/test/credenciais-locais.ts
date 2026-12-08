import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Senhas do Postgres local, geradas pelo banco:local em .banco-local/ (fora do Git). Nunca vão para log ou saída.
// No CI não há esse arquivo: TEST_APP_EVENTOS_URL traz a senha descartável do app_eventos, só em 127.0.0.1.
// Se o arquivo existe, ele ganha — o banco:local continua em 127.0.0.1:55432 mesmo com a variável no ambiente.

export const PASTA_DO_BANCO_LOCAL = path.resolve(import.meta.dirname, "../../.banco-local");
export const ARQUIVO_DE_CREDENCIAIS = path.join(PASTA_DO_BANCO_LOCAL, "credenciais.json");
export const HOST_LOCAL = "127.0.0.1";
export const PORTA_LOCAL = 55432;

export type CredenciaisLocais = { postgres: string; app_eventos: string };

/** 16 ou mais: letras, números e hífen. Igual ao que o script do CI aceita. */
const SENHA_DE_TESTE = /^[A-Za-z0-9-]{16,}$/;

export type UrlDoAppEventosDeTeste = { senha: string; host: string; porta: number };

/**
 * Lê a URL do app_eventos de teste. Só 127.0.0.1, sem query. Senha igual à do postgres (ou a palavra postgres)
 * não serve: é a mesma credencial em outro lugar.
 */
export function urlDoAppEventosDeTeste(bruta: string | undefined, senhaDoPostgres: string | null): UrlDoAppEventosDeTeste | null {
  if (!bruta) return null;
  let url: URL;
  try {
    url = new URL(bruta);
  } catch {
    return null;
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") return null;
  if (url.username !== "app_eventos") return null;
  if (url.search !== "" || url.hash !== "") return null;
  if (url.hostname !== "127.0.0.1") return null;
  if (!SENHA_DE_TESTE.test(url.password)) return null;
  if (url.password === "postgres" || (senhaDoPostgres !== null && url.password === senhaDoPostgres)) return null;
  const porta = url.port === "" ? 5432 : Number(url.port);
  if (!Number.isInteger(porta) || porta < 1 || porta > 65535) return null;
  const banco = url.pathname.slice(1);
  if (!/^[A-Za-z0-9_]+$/.test(banco)) return null;
  return { senha: url.password, host: url.hostname, porta };
}

function senhaDoPostgresDeTeste(): string | null {
  const bruta = process.env.TEST_DATABASE_URL;
  if (!bruta || bruta === "local") return null;
  try {
    const url = new URL(bruta);
    return url.username === "postgres" && url.password.length > 0 ? url.password : null;
  } catch {
    return null;
  }
}

function lerArquivoDeCredenciais(): CredenciaisLocais | null {
  if (!existsSync(ARQUIVO_DE_CREDENCIAIS)) return null;
  const lido = JSON.parse(readFileSync(ARQUIVO_DE_CREDENCIAIS, "utf8")) as Partial<CredenciaisLocais>;
  return typeof lido.postgres === "string" && typeof lido.app_eventos === "string"
    ? { postgres: lido.postgres, app_eventos: lido.app_eventos }
    : null;
}

export function temArquivoDeCredenciais(): boolean {
  return existsSync(ARQUIVO_DE_CREDENCIAIS);
}

export function lerCredenciaisLocais(): CredenciaisLocais | null {
  const doArquivo = lerArquivoDeCredenciais();
  if (doArquivo) return doArquivo;
  const daUrl = urlDoAppEventosDeTeste(process.env.TEST_APP_EVENTOS_URL, senhaDoPostgresDeTeste());
  if (!daUrl) return null;
  // O postgres daqui não é senha de superusuário: quem administra o teste usa TEST_DATABASE_URL.
  return { postgres: "", app_eventos: daUrl.senha };
}

function destinoDaUrlLocal(): { host: string; porta: number } {
  if (!temArquivoDeCredenciais()) {
    const daUrl = urlDoAppEventosDeTeste(process.env.TEST_APP_EVENTOS_URL, senhaDoPostgresDeTeste());
    if (daUrl) return { host: daUrl.host, porta: daUrl.porta };
  }
  return { host: HOST_LOCAL, porta: PORTA_LOCAL };
}

export function urlLocal(usuario: keyof CredenciaisLocais, senha: string, banco: string): string {
  const { host, porta } = destinoDaUrlLocal();
  return `postgresql://${usuario}:${encodeURIComponent(senha)}@${host}:${porta}/${banco}`;
}

/** URL sem a senha, para mostrar no terminal. Sempre o cluster do banco:local. */
export function urlLocalParaExibir(usuario: keyof CredenciaisLocais, banco: string): string {
  return `postgresql://${usuario}:***@${HOST_LOCAL}:${PORTA_LOCAL}/${banco}`;
}
