// npm run banco:local
// Recria do zero o banco eventos_local (Postgres em .banco-local/, porta 55432): estrutura do GH + migrations,
// cópia somente leitura da origem (papel app_eventos_copia em ORIGEM_DATABASE_URL) e staff fictício.
// Não usa a DATABASE_URL do app. Nada é escrito na origem.
// O banco novo é montado à parte e só toma o lugar do anterior quando fica pronto: se a leitura da origem falhar
// (senha, rede), o banco local que já existia continua como estava.
import { exigirOrigem, limparAmbienteDoPostgres, registroDeCopia } from "@/core/db/copia-segura";
import { lerCredenciaisLocais, urlLocalParaExibir } from "@/test/credenciais-locais";

import { semSegredo } from "./copiar-producao";
import { montarBanco } from "./montar";
import { garantirPostgres, NOME_BANCO, urlAdmin } from "./postgres";
import { gravarRegistroDaCopia, quemDoProcesso } from "./registro-da-copia";

limparAmbienteDoPostgres(process.env);

let urlOrigem: string;
try {
  urlOrigem = exigirOrigem(process.env.ORIGEM_DATABASE_URL);
} catch (erro: unknown) {
  console.error(erro instanceof Error ? erro.message : "Defina ORIGEM_DATABASE_URL.");
  process.exit(1);
}

try {
  const credenciais = garantirPostgres();
  const resultado = await montarBanco({
    nome: NOME_BANCO,
    urlDoServidor: (banco) => urlAdmin(credenciais, banco),
    marcador: "local",
    // O app local conecta como app_eventos (doc 09 §6.3): os grants e as políticas são exercitados de verdade.
    senhaDoApp: credenciais.app_eventos,
    urlOrigem,
    nomeDaOrigem: "ORIGEM_DATABASE_URL",
    semCopia: false,
    hostPermitido: null,
  });
  const agora = new Date();
  gravarRegistroDaCopia(
    registroDeCopia({
      quando: agora.toISOString(),
      quem: quemDoProcesso(),
      semCopia: false,
      origem: resultado.origem,
      destino: resultado.destino,
      linhas: resultado.linhasCopiadas,
    }),
    agora,
  );
  console.log(`\nPronto: ${urlLocalParaExibir("app_eventos", NOME_BANCO)} (senhas em .banco-local/credenciais.json)`);
  console.log("Suba o app com: npm run dev:local");
} catch (erro: unknown) {
  let mensagem = semSegredo(erro instanceof Error ? erro.message : String(erro), urlOrigem);
  for (const senha of Object.values(lerCredenciaisLocais() ?? {})) mensagem = mensagem.split(senha).join("***");
  console.error(`\nFalhou: ${mensagem}`);
  process.exitCode = 1;
}
