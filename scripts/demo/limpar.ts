import { type AlvoDoComando, RecusaDaGuarda } from "@/modules/demo-seed";

import { dryRunDaLimpeza, limparNoBanco, type RelatorioDeLimpeza } from "./aplicar-limpeza";
import { conectar, semSegredo } from "./sessao";

export type OpcoesDaLimpeza = { url: string; alvo: AlvoDoComando; refDigitada?: string; atorUsuarioId: string; aplicar: boolean };

export async function limparDemo(opcoes: OpcoesDaLimpeza): Promise<RelatorioDeLimpeza> {
  if (opcoes.aplicar && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(opcoes.atorUsuarioId)) {
    throw new Error("ator ausente ou inválido: passe --ator com o core.usuario do dono");
  }
  const cliente = await conectar({ url: opcoes.url, alvo: opcoes.alvo, refDigitada: opcoes.refDigitada });
  try {
    if (!opcoes.aplicar) return await dryRunDaLimpeza(cliente);
    return await limparNoBanco(cliente, opcoes.atorUsuarioId);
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

function imprimir(relatorio: RelatorioDeLimpeza, aplicar: boolean): void {
  console.log(aplicar ? "limpeza aplicada" : "dry-run");
  for (const [tabela, n] of Object.entries(relatorio.contagens).sort(([a], [b]) => a.localeCompare(b))) console.log(`  ${tabela}=${n}`);
  if (Object.keys(relatorio.contagens).length === 0) console.log("  (manifesto vivo vazio)");
  for (const bloqueio of relatorio.bloqueios) console.log(`  bloqueio ${bloqueio.tipo}=${bloqueio.n}`);
  if (aplicar) console.log(`removidos=${relatorio.removidos} auditoria=${relatorio.auditoria ? "sim" : "nao"}`);
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const url = process.env.SEED_DATABASE_URL;
  if (!url) {
    console.error("Defina SEED_DATABASE_URL.");
    return 1;
  }
  const aplicar = argv.includes("--aplicar");
  try {
    const relatorio = await limparDemo({ url, alvo: alvoDe(argv), refDigitada: argumento(argv, "--ref"), atorUsuarioId: argumento(argv, "--ator") ?? "", aplicar });
    imprimir(relatorio, aplicar);
    return relatorio.bloqueios.length > 0 && aplicar ? 1 : 0;
  } catch (erro) {
    const mensagem = erro instanceof RecusaDaGuarda ? `guarda: ${erro.motivo}` : erro instanceof Error ? erro.message : String(erro);
    console.error(semSegredo(mensagem, url));
    return 1;
  }
}

const invocado = process.argv[1]?.endsWith("limpar.ts") || process.argv[1]?.endsWith("limpar.js");
if (invocado) process.exit(await main());
