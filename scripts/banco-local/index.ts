// npm run banco:local
// Recria do zero o banco eventos_local (Postgres em .banco-local/, porta 55432): estrutura do GH + migrations,
// cópia somente leitura da produção (polos, locais, eventos, escalas e cadastros) e staff fictício.
// Origem: ORIGEM_DATABASE_URL ou, se vazia, a DATABASE_URL do .env. Nada é escrito na origem.
// O banco novo é montado à parte e só toma o lugar do anterior quando fica pronto: se a leitura da produção falhar
// (senha, rede), o banco local que já existia continua como estava.
import { lerCredenciaisLocais, urlLocalParaExibir } from "@/test/credenciais-locais";

import { semSegredo } from "./copiar-producao";
import { montarBanco } from "./montar";
import { garantirPostgres, NOME_BANCO, urlAdmin } from "./postgres";

const urlOrigem = process.env.ORIGEM_DATABASE_URL || process.env.DATABASE_URL;
if (!urlOrigem) {
  console.error("Defina DATABASE_URL (no .env) ou ORIGEM_DATABASE_URL com o banco de origem.");
  process.exit(1);
}

try {
  const credenciais = garantirPostgres();
  await montarBanco({
    nome: NOME_BANCO,
    urlDoServidor: (banco) => urlAdmin(credenciais, banco),
    marcador: "local",
    // O app local conecta como app_eventos (doc 09 §6.3): os grants e as políticas são exercitados de verdade.
    senhaDoApp: credenciais.app_eventos,
    urlOrigem,
    nomeDaOrigem: process.env.ORIGEM_DATABASE_URL ? "ORIGEM_DATABASE_URL" : "a DATABASE_URL do .env (ORIGEM_DATABASE_URL vazia)",
  });
  console.log(`\nPronto: ${urlLocalParaExibir("app_eventos", NOME_BANCO)} (senhas em .banco-local/credenciais.json)`);
  console.log("Suba o app com: npm run dev:local");
} catch (erro: unknown) {
  let mensagem = semSegredo(erro instanceof Error ? erro.message : String(erro), urlOrigem);
  for (const senha of Object.values(lerCredenciaisLocais() ?? {})) mensagem = mensagem.split(senha).join("***");
  console.error(`\nFalhou: ${mensagem}`);
  process.exitCode = 1;
}
