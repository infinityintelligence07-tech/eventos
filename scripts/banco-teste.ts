// npm run banco:teste
// Monta (ou recria) o banco do ambiente de teste publicado (docs/11): mesma receita do banco:local, num Postgres
// próprio do ambiente de teste. Estrutura do GH + migrations, cópia somente leitura da produção (mascarada) e
// staff fictício, com o marcador eventos.ambiente = 'teste'.
//
// Variáveis (no .env ou na linha de comando; este arquivo não imprime o valor delas):
//   TESTE_DATABASE_URL    administrador do Postgres de teste
//   TESTE_SENHA_DO_APP    senha do app_eventos (e do app_eventos_leitura) nesse Postgres
//   ORIGEM_DATABASE_URL   leitura da origem, papel app_eventos_copia. Obrigatória, salvo TESTE_SEM_COPIA=1.
//                         Nunca cai na DATABASE_URL do app.
//   TESTE_HOST_PERMITIDO  host canônico fora do loopback (o Postgres de teste no Easypanel). Sem ela, só
//                         127.0.0.1, localhost e [::1].
//   TESTE_SEM_COPIA       1 = só estrutura e semente fictícia, sem origem.
import { exigirOrigem, hostExplicito, limparAmbienteDoPostgres, registroDeCopia, semCopiaPedida } from "@/core/db/copia-segura";

import { semSegredo } from "./banco-local/copiar-producao";
import { montarBanco } from "./banco-local/montar";
import { gravarRegistroDaCopia, quemDoProcesso } from "./banco-local/registro-da-copia";

limparAmbienteDoPostgres(process.env);

const NOME_DO_BANCO = "eventos_teste";

function falhar(mensagem: string): never {
  console.error(mensagem);
  process.exit(1);
}

function validar<T>(ler: () => T): T {
  try {
    return ler();
  } catch (erro: unknown) {
    falhar(erro instanceof Error ? erro.message : "Falha na validação.");
  }
}

const urlDoServidor = process.env.TESTE_DATABASE_URL;
const senhaDoApp = process.env.TESTE_SENHA_DO_APP;
const semCopia = validar(() => semCopiaPedida(process.env.TESTE_SEM_COPIA));
const hostPermitido = validar(() => hostExplicito(process.env.TESTE_HOST_PERMITIDO));
const urlOrigem = semCopia ? null : validar(() => exigirOrigem(process.env.ORIGEM_DATABASE_URL));

if (!urlDoServidor) falhar("Defina TESTE_DATABASE_URL com o administrador do Postgres de teste.");
if (!senhaDoApp || senhaDoApp.length < 16) falhar("Defina TESTE_SENHA_DO_APP com pelo menos 16 caracteres (senha do app_eventos no banco de teste).");

function urlPara(banco = "postgres"): string {
  const url = new URL(urlDoServidor as string);
  url.pathname = `/${banco}`;
  return url.toString();
}

const esconder = (mensagem: string) => {
  let limpa = urlOrigem ? semSegredo(mensagem, urlOrigem) : mensagem;
  limpa = semSegredo(limpa, urlDoServidor);
  limpa = limpa.split(senhaDoApp).join("***");
  return limpa;
};

try {
  console.log(semCopia ? `Banco de teste só com dados fictícios (banco ${NOME_DO_BANCO}).` : `Banco de teste com cópia mascarada (banco ${NOME_DO_BANCO}).`);
  const resultado = await montarBanco({
    nome: NOME_DO_BANCO,
    urlDoServidor: urlPara,
    marcador: "teste",
    senhaDoApp,
    urlOrigem,
    nomeDaOrigem: "ORIGEM_DATABASE_URL",
    semCopia,
    hostPermitido,
  });
  const agora = new Date();
  gravarRegistroDaCopia(
    registroDeCopia({
      quando: agora.toISOString(),
      quem: quemDoProcesso(),
      semCopia,
      origem: resultado.origem,
      destino: resultado.destino,
      linhas: resultado.linhasCopiadas,
    }),
    agora,
  );
  console.log(`\nPronto. No serviço de teste (Easypanel), com EVENTOS_MODO=teste:`);
  console.log(`  DATABASE_URL=postgresql://app_eventos:<TESTE_SENHA_DO_APP>@<host interno do Postgres de teste>:5432/${NOME_DO_BANCO}`);
  console.log(`  DATABASE_URL_LEITURA=postgresql://app_eventos_leitura:<TESTE_SENHA_DO_APP>@<host interno do Postgres de teste>:5432/${NOME_DO_BANCO}`);
  console.log("Roteiro completo: docs/11-ambiente-de-teste.md");
} catch (erro: unknown) {
  console.error(`\nFalhou: ${esconder(erro instanceof Error ? erro.message : String(erro))}`);
  process.exitCode = 1;
}
