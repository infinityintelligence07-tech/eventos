// npm run banco:teste
// Monta (ou recria) o banco do ambiente de teste publicado (docs/11): mesma receita do banco:local, num Postgres
// próprio do ambiente de teste. Estrutura do GH + migrations, cópia somente leitura da produção e staff fictício,
// com o marcador eventos.ambiente = 'teste' (é ele que libera o "Entrar como" e a escrita só nesse banco).
//
// Variáveis (no .env ou na linha de comando):
//   TESTE_DATABASE_URL   administrador do Postgres de teste (ex.: postgresql://postgres:<senha>@<host>:<porta>/postgres)
//   TESTE_SENHA_DO_APP   senha que o papel app_eventos terá nesse Postgres (a mesma vai na DATABASE_URL do serviço)
//   ORIGEM_DATABASE_URL  leitura da produção (papel app_eventos_copia); se vazia, usa a DATABASE_URL
import { hostDaUrl } from "@/core/config/banco-local";

import { semSegredo } from "./banco-local/copiar-producao";
import { montarBanco } from "./banco-local/montar";

const NOME_DO_BANCO = "eventos_teste";
/** A produção mora no Supabase: este comando apaga e recria bancos, então nunca roda contra um servidor de lá. */
const HOSTS_DA_PRODUCAO = [".supabase.co", ".supabase.com", ".supabase.net"];

function falhar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}

const urlDoServidor = process.env.TESTE_DATABASE_URL;
const senhaDoApp = process.env.TESTE_SENHA_DO_APP;
const urlOrigem = process.env.ORIGEM_DATABASE_URL || process.env.DATABASE_URL;

if (!urlDoServidor) falhar("Defina TESTE_DATABASE_URL com o administrador do Postgres de teste.");
if (!senhaDoApp || senhaDoApp.length < 16) falhar("Defina TESTE_SENHA_DO_APP com pelo menos 16 caracteres (senha do app_eventos no banco de teste).");
if (!urlOrigem) falhar("Defina ORIGEM_DATABASE_URL (ou DATABASE_URL) com o banco de origem da cópia.");

const host = hostDaUrl(urlDoServidor);
if (!host) falhar("TESTE_DATABASE_URL inválida ou com host, hostaddr ou options.");
if (HOSTS_DA_PRODUCAO.some((sufixo) => host.endsWith(sufixo))) {
  falhar("Recusado: TESTE_DATABASE_URL aponta para o Supabase, onde está a produção. O ambiente de teste precisa de um Postgres próprio.");
}
if (urlDoServidor === urlOrigem) falhar("Recusado: o banco de teste e a origem da cópia são a mesma conexão.");

function urlPara(banco = "postgres"): string {
  const url = new URL(urlDoServidor as string);
  url.pathname = `/${banco}`;
  return url.toString();
}

const esconder = (mensagem: string) => {
  let limpa = semSegredo(semSegredo(mensagem, urlOrigem), urlDoServidor);
  limpa = limpa.split(senhaDoApp).join("***");
  return limpa;
};

try {
  console.log(`Banco de teste em ${host} (banco ${NOME_DO_BANCO}).`);
  await montarBanco({
    nome: NOME_DO_BANCO,
    urlDoServidor: urlPara,
    marcador: "teste",
    senhaDoApp,
    urlOrigem,
    nomeDaOrigem: process.env.ORIGEM_DATABASE_URL ? "ORIGEM_DATABASE_URL" : "a DATABASE_URL (ORIGEM_DATABASE_URL vazia)",
  });
  console.log(`\nPronto. No serviço de teste (Easypanel), com EVENTOS_MODO=teste:`);
  console.log(`  DATABASE_URL=postgresql://app_eventos:<TESTE_SENHA_DO_APP>@<host interno do Postgres de teste>:5432/${NOME_DO_BANCO}`);
  console.log(`  DATABASE_URL_LEITURA=postgresql://app_eventos_leitura:<TESTE_SENHA_DO_APP>@<host interno do Postgres de teste>:5432/${NOME_DO_BANCO}`);
  console.log("Roteiro completo: docs/11-ambiente-de-teste.md");
} catch (erro: unknown) {
  console.error(`\nFalhou: ${esconder(erro instanceof Error ? erro.message : String(erro))}`);
  process.exitCode = 1;
}
