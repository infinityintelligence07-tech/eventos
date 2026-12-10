import { type AlvoDoComando, RecusaDaGuarda } from "@/modules/demo-seed";

import { dryRunDaLimpeza, limparNoBanco, type RelatorioDeLimpeza } from "./aplicar-limpeza";
import { conectar, exigirAtorDoPapel, type OpcoesDeConexao, registrarRecusa, semSegredo } from "./sessao";

export type OpcoesDaLimpeza = OpcoesDeConexao & { atorUsuarioId: string; aplicar: boolean };

export async function limparDemo(opcoes: OpcoesDaLimpeza): Promise<RelatorioDeLimpeza> {
  if (opcoes.aplicar && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(opcoes.atorUsuarioId)) {
    registrarRecusa("ator-invalido");
    throw new Error("ator ausente ou inválido: passe --ator com o core.usuario do dono");
  }
  let sessao;
  try {
    sessao = await conectar(opcoes);
  } catch (erro) {
    if (erro instanceof RecusaDaGuarda) registrarRecusa(erro.motivo);
    throw erro;
  }
  try {
    if (opcoes.aplicar) await exigirAtorDoPapel(sessao.cliente, opcoes.atorUsuarioId);
    if (!opcoes.aplicar) return await dryRunDaLimpeza(sessao.cliente);
    return await limparNoBanco(sessao.cliente, opcoes.atorUsuarioId, sessao.contexto);
  } finally {
    await sessao.cliente.end();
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
  const alvo = alvoDe(argv);
  if (!url) {
    console.error("Defina SEED_DATABASE_URL.");
    return 1;
  }
  if (alvo === "producao" && !process.env.SEED_REF_ESPERADA) {
    console.error("Defina SEED_REF_ESPERADA.");
    return 1;
  }
  const aplicar = argv.includes("--aplicar");
  try {
    const relatorio = await limparDemo({
      url,
      alvo,
      refDigitada: argumento(argv, "--ref"),
      refEsperada: process.env.SEED_REF_ESPERADA,
      atorUsuarioId: argumento(argv, "--ator") ?? "",
      aplicar,
    });
    imprimir(relatorio, aplicar);
    return relatorio.bloqueios.length > 0 && aplicar ? 1 : 0;
  } catch (erro) {
    const code = erro && typeof erro === "object" && "code" in erro ? String((erro as { code?: string }).code ?? "") : "";
    const mensagem = erro instanceof RecusaDaGuarda ? `guarda: ${erro.motivo}` : erro instanceof Error ? erro.message : String(erro);
    console.error(semSegredo(code ? `${mensagem} (SQLSTATE ${code})` : mensagem, url));
    return 1;
  }
}

const invocado = process.argv[1]?.endsWith("limpar.ts") || process.argv[1]?.endsWith("limpar.js");
if (invocado) process.exit(await main());
