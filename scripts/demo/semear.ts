import { aceiteDaExecucao, aceiteDosArgumentos, type AlvoDoComando, RecusaDaGuarda } from "@/modules/demo-seed";

import { semearNoBanco, type ResultadoDoSeed } from "./aplicar-seed";
import { lerPrecheck, RecusaDaPremissa } from "./precheck";
import { conectar, exigirAtorDoPapel, type OpcoesDeConexao, registrarRecusa, semSegredo } from "./sessao";

export type OpcoesDoSeed = OpcoesDeConexao & {
  atorUsuarioId: string;
  aceitarPessoasIam?: number;
  aprovacao?: string;
  /** Opção B: contagens exatas de teste. Só valem junto de `aceitarPessoasIam`. */
  aceitarMensagensEnviadas?: number;
  aceitarRegistroUsuario?: number;
};

export async function semearDemo(opcoes: OpcoesDoSeed): Promise<ResultadoDoSeed> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(opcoes.atorUsuarioId)) {
    registrarRecusa("ator-invalido");
    throw new Error("ator ausente ou inválido: passe --ator com o core.usuario do dono");
  }
  const aceite = aceiteDaExecucao(opcoes.alvo, opcoes.aceitarPessoasIam, opcoes.aprovacao, {
    mensagensEnviadas: opcoes.aceitarMensagensEnviadas,
    registroUsuario: opcoes.aceitarRegistroUsuario,
  });
  let sessao;
  try {
    sessao = await conectar(opcoes);
  } catch (erro) {
    if (erro instanceof RecusaDaGuarda) registrarRecusa(erro.motivo);
    throw erro;
  }
  try {
    await exigirAtorDoPapel(sessao.cliente, opcoes.atorUsuarioId);
    const precheck = await lerPrecheck(sessao.cliente, aceite);
    return await semearNoBanco(sessao.cliente, opcoes.atorUsuarioId, precheck, sessao.contexto, aceite);
  } catch (erro) {
    if (erro instanceof RecusaDaPremissa) registrarRecusa("premissa");
    throw erro;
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
  try {
    const aceite = aceiteDosArgumentos(argv, alvo);
    const resultado = await semearDemo({
      url,
      alvo,
      refDigitada: argumento(argv, "--ref"),
      refEsperada: process.env.SEED_REF_ESPERADA,
      atorUsuarioId: argumento(argv, "--ator") ?? "",
      aceitarPessoasIam: aceite?.n,
      aprovacao: aceite?.aprovacao,
      aceitarMensagensEnviadas: aceite?.mensagensEnviadas,
      aceitarRegistroUsuario: aceite?.registroUsuario,
    });
    console.log(`execucao=${resultado.execucao} inseridos=${resultado.inseridos} auditoria=${resultado.auditoria ? "sim" : "nao"}`);
    for (const [tabela, n] of Object.entries(resultado.contagens).sort(([a], [b]) => a.localeCompare(b))) console.log(`  ${tabela}=${n}`);
    return 0;
  } catch (erro) {
    const code = erro && typeof erro === "object" && "code" in erro ? String((erro as { code?: string }).code ?? "") : "";
    const mensagem = erro instanceof RecusaDaGuarda ? `guarda: ${erro.motivo}` : erro instanceof RecusaDaPremissa ? `premissa: ${erro.message}` : erro instanceof Error ? erro.message : String(erro);
    console.error(semSegredo(code ? `${mensagem} (SQLSTATE ${code})` : mensagem, url));
    return 1;
  }
}

const invocado = process.argv[1]?.endsWith("semear.ts") || process.argv[1]?.endsWith("semear.js");
if (invocado) process.exit(await main());
