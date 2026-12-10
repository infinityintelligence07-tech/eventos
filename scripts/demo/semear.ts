import { aceiteDaExecucao, aceiteDosArgumentos, type AlvoDoComando, RecusaDaGuarda } from "@/modules/demo-seed";

import { limparNoBanco } from "./aplicar-limpeza";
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
  /** A "data de hoje" da demonstração (AAAA-MM-DD). Sem ela, vale o relógio do banco. */
  hoje?: string;
  /** Dia em que o histórico começa (AAAA-MM-DD). Sem ele, seis meses antes de `hoje`. */
  desde?: string;
  /** Troca a demonstração: antes de gravar, tira a anterior (a mesma limpeza do `demo:limpar --aplicar`), na mesma conexão. */
  trocar?: boolean;
};

/** `removidosAntes` só vem quando a execução trocou a demonstração (`trocar`). */
export type ResultadoDaExecucao = ResultadoDoSeed & { removidosAntes?: number };

export async function semearDemo(opcoes: OpcoesDoSeed): Promise<ResultadoDaExecucao> {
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
    // A limpeza fecha a transação dela antes de o seed começar: se ela parar num bloqueio, nada novo é gravado.
    const limpeza = opcoes.trocar ? await limparNoBanco(sessao.cliente, opcoes.atorUsuarioId, sessao.contexto) : null;
    const precheck = await lerPrecheck(sessao.cliente, aceite);
    const resultado = await semearNoBanco(sessao.cliente, opcoes.atorUsuarioId, precheck, sessao.contexto, aceite, { hoje: opcoes.hoje, desde: opcoes.desde });
    return limpeza ? { ...resultado, removidosAntes: limpeza.removidos } : resultado;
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
      hoje: argumento(argv, "--hoje"),
      desde: argumento(argv, "--desde"),
      trocar: argv.includes("--trocar"),
    });
    if (resultado.removidosAntes !== undefined) console.log(`limpeza removidos=${resultado.removidosAntes}`);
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
