import { type AlvoDoComando, RecusaDaGuarda } from "@/modules/demo-seed";

import { semearNoBanco, type ResultadoDoSeed } from "./aplicar-seed";
import { lerPrecheck, RecusaDaPremissa } from "./precheck";
import { conectar, type OpcoesDeConexao, semSegredo } from "./sessao";

export type OpcoesDoSeed = OpcoesDeConexao & { atorUsuarioId: string };

export async function semearDemo(opcoes: OpcoesDoSeed): Promise<ResultadoDoSeed> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(opcoes.atorUsuarioId)) {
    throw new Error("ator ausente ou inválido: passe --ator com o core.usuario do dono");
  }
  const cliente = await conectar(opcoes);
  try {
    const precheck = await lerPrecheck(cliente);
    return await semearNoBanco(cliente, opcoes.atorUsuarioId, precheck);
  } finally {
    await cliente.end();
  }
}

function argumento(argv: string[], nome: string): string | undefined {
  const igual = argv.find((item) => item.startsWith(`${nome}=`));
  if (igual) return igual.slice(nome.length + 1);
  const indice = argv.indexOf(nome);
  if (indice < 0) return undefined;
  return argv[indice + 1];
}

function alvoDe(argv: string[]): AlvoDoComando {
  if (argv.includes("--alvo=producao") || (argv.includes("--alvo") && argv[argv.indexOf("--alvo") + 1] === "producao")) return "producao";
  return "local";
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const url = process.env.SEED_DATABASE_URL;
  if (!url) {
    console.error("Defina SEED_DATABASE_URL.");
    return 1;
  }
  try {
    const resultado = await semearDemo({ url, alvo: alvoDe(argv), refDigitada: argumento(argv, "--ref"), atorUsuarioId: argumento(argv, "--ator") ?? "" });
    console.log(`execucao=${resultado.execucao} inseridos=${resultado.inseridos} auditoria=${resultado.auditoria ? "sim" : "nao"}`);
    for (const [tabela, n] of Object.entries(resultado.contagens).sort(([a], [b]) => a.localeCompare(b))) console.log(`  ${tabela}=${n}`);
    return 0;
  } catch (erro) {
    const mensagem = erro instanceof RecusaDaGuarda ? `guarda: ${erro.motivo}` : erro instanceof RecusaDaPremissa ? `premissa: ${erro.message}` : erro instanceof Error ? erro.message : String(erro);
    console.error(semSegredo(mensagem, url));
    return 1;
  }
}

const invocado = process.argv[1]?.endsWith("semear.ts") || process.argv[1]?.endsWith("semear.js");
if (invocado) process.exit(await main());
