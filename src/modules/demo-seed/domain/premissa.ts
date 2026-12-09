/** Ações de usuário mais novas que isto, fora do próprio seed, contradizem "sem dado real". */
export const DIAS_DE_USUARIO_RECENTE = 30;

export type PremissaLida = {
  sensivel: number;
  mensagensEnviadasForaDoSeed: number;
  registroAcaoUsuarioRecente: number;
  /** Staff já ligada ao IAM (`pessoas_com_iam` de eventos.seed_precheck, em eventos.pessoa_evento). */
  pessoasComIam: number;
  pessoasTotal: number;
};

/**
 * Opção B: contagens de teste que o usuário aceita, exatas. Cada uma só existe se a flag veio.
 * Ausente = aquele sinal continua tendo de ser zero.
 */
export type AceiteDeTestes = {
  /** `--aceitar-mensagens-enviadas`: mensagens ENVIADAS fora do manifesto. */
  mensagensEnviadas?: number;
  /** `--aceitar-registro-usuario`: registro_acao de USUARIO nos últimos DIAS_DE_USUARIO_RECENTE dias. */
  registroUsuario?: number;
};

/** Override da opção A, com a opção B junto quando vier. O texto de `aprovacao` vem da execução; não fica fixo aqui. */
export type AceiteDePessoasIam = { n: number; aprovacao: string } & AceiteDeTestes;

function inteiroDaFlag(nome: string, valor: string | undefined): number | undefined {
  if (valor === undefined) return undefined;
  if (!/^[0-9]+$/.test(valor)) throw new Error(`${nome} inválido: use um inteiro >= 0`);
  return Number(valor);
}

function conferirTestes(testes: AceiteDeTestes | undefined): AceiteDeTestes {
  const saida: AceiteDeTestes = {};
  const pares = [
    ["aceitar-mensagens-enviadas", "mensagensEnviadas"],
    ["aceitar-registro-usuario", "registroUsuario"],
  ] as const;
  for (const [nome, chave] of pares) {
    const valor = testes?.[chave];
    if (valor === undefined) continue;
    if (!Number.isSafeInteger(valor) || valor < 0) throw new Error(`${nome} inválido: use um inteiro >= 0`);
    saida[chave] = valor;
  }
  return saida;
}

/**
 * Nulo quando a flag não veio. Com a flag, N é inteiro >= 0 e `--aprovacao` não pode ser vazio.
 * Qualquer outro texto aborta na borda, antes de conectar.
 */
export function interpretarAceite(entrada: {
  aceitar?: string;
  aprovacao?: string;
  mensagensEnviadas?: string;
  registroUsuario?: string;
}): AceiteDePessoasIam | null {
  const testes: AceiteDeTestes = {
    mensagensEnviadas: inteiroDaFlag("aceitar-mensagens-enviadas", entrada.mensagensEnviadas),
    registroUsuario: inteiroDaFlag("aceitar-registro-usuario", entrada.registroUsuario),
  };
  if (entrada.aceitar === undefined) return conferirAceiteNumerico(undefined, entrada.aprovacao, testes);
  if (!/^[0-9]+$/.test(entrada.aceitar)) throw new Error("aceitar-pessoas-iam inválido: use um inteiro >= 0");
  return conferirAceiteNumerico(Number(entrada.aceitar), entrada.aprovacao, testes);
}

/**
 * A mesma regra, para quem já tem o número (a chamada de semearDemo).
 * As flags da opção B só valem junto de `--aceitar-pessoas-iam`: sozinhas, abortam na borda.
 */
export function conferirAceiteNumerico(
  n: number | undefined,
  aprovacao: string | undefined,
  testes?: AceiteDeTestes,
): AceiteDePessoasIam | null {
  const conferidos = conferirTestes(testes);
  if (n === undefined) {
    if (Object.keys(conferidos).length > 0) {
      throw new Error("aceitar-mensagens-enviadas e aceitar-registro-usuario exigem --aceitar-pessoas-iam");
    }
    return null;
  }
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("aceitar-pessoas-iam inválido: use um inteiro >= 0");
  const texto = aprovacao?.trim() ?? "";
  if (!texto) throw new Error("passe --aprovacao com a decisão do usuário");
  return { n, aprovacao: texto, ...conferidos };
}

function valorDoArgumento(argv: readonly string[], nome: string): string | undefined {
  const igual = argv.find((item) => item.startsWith(`${nome}=`));
  if (igual) return igual.slice(nome.length + 1);
  const indice = argv.indexOf(nome);
  if (indice < 0) return undefined;
  return argv[indice + 1];
}

/**
 * A flag só existe na linha de comando. Ambiente e alvo local não entram.
 * Em produção, `--aprovacao` vazio aborta antes de conectar.
 */
export function aceiteDosArgumentos(argv: readonly string[], alvo: "local" | "producao"): AceiteDePessoasIam | null {
  if (alvo !== "producao") return null;
  return interpretarAceite({
    aceitar: valorDoArgumento(argv, "--aceitar-pessoas-iam"),
    aprovacao: valorDoArgumento(argv, "--aprovacao"),
    mensagensEnviadas: valorDoArgumento(argv, "--aceitar-mensagens-enviadas"),
    registroUsuario: valorDoArgumento(argv, "--aceitar-registro-usuario"),
  });
}

/** No alvo local a flag não entra. Em produção vale a igualdade exata com N. */
export function aceiteDaExecucao(
  alvo: "local" | "producao",
  n: number | undefined,
  aprovacao: string | undefined,
  testes?: AceiteDeTestes,
): AceiteDePessoasIam | null {
  if (alvo !== "producao") return null;
  return conferirAceiteNumerico(n, aprovacao, testes);
}

/**
 * Nulo = a premissa se sustenta. Texto = o desvio que aborta o seed.
 * Sem a flag, pessoas_com_iam > 0 aborta e contagem 0 segue.
 * Com a flag (só no alvo de produção), qualquer contagem diferente de N aborta, maior ou menor.
 * Mensagem enviada e ação de usuário recente seguem a mesma regra, cada uma com a sua flag (opção B).
 * `sensivel` não tem flag: qualquer linha aborta.
 */
export function desvioDaPremissa(lida: PremissaLida, aceite: AceiteDePessoasIam | null = null): string | null {
  if (aceite) {
    if (lida.pessoasComIam !== aceite.n) return `pessoas_com_iam contado=${lida.pessoasComIam} aceitar_pessoas_iam=${aceite.n}`;
  } else if (lida.pessoasComIam > 0) {
    return `pessoa_evento com iam_control_user_id: ${lida.pessoasComIam} (possível dado real)`;
  }
  if (lida.sensivel > 0) return `sensivel tem ${lida.sensivel} linha(s)`;
  if (aceite?.mensagensEnviadas !== undefined) {
    if (lida.mensagensEnviadasForaDoSeed !== aceite.mensagensEnviadas) {
      return `mensagens_enviadas_fora_do_seed contado=${lida.mensagensEnviadasForaDoSeed} aceitar_mensagens_enviadas=${aceite.mensagensEnviadas}`;
    }
  } else if (lida.mensagensEnviadasForaDoSeed > 0) {
    return `mensagens ENVIADAS fora do manifesto: ${lida.mensagensEnviadasForaDoSeed}`;
  }
  if (aceite?.registroUsuario !== undefined) {
    if (lida.registroAcaoUsuarioRecente !== aceite.registroUsuario) {
      return `registro_usuario_recente contado=${lida.registroAcaoUsuarioRecente} aceitar_registro_usuario=${aceite.registroUsuario}`;
    }
  } else if (lida.registroAcaoUsuarioRecente > 0) {
    return `registro_acao de USUARIO recente: ${lida.registroAcaoUsuarioRecente}`;
  }
  return null;
}
