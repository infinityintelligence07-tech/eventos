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

/** Override da opção A. O texto de `aprovacao` vem da execução; não fica fixo aqui. */
export type AceiteDePessoasIam = { n: number; aprovacao: string };

/**
 * Nulo quando a flag não veio. Com a flag, N é inteiro >= 0 e `--aprovacao` não pode ser vazio.
 * Qualquer outro texto aborta na borda, antes de conectar.
 */
export function interpretarAceite(entrada: { aceitar?: string; aprovacao?: string }): AceiteDePessoasIam | null {
  if (entrada.aceitar === undefined) return null;
  if (!/^[0-9]+$/.test(entrada.aceitar)) throw new Error("aceitar-pessoas-iam inválido: use um inteiro >= 0");
  return conferirAceiteNumerico(Number(entrada.aceitar), entrada.aprovacao);
}

/** A mesma regra, para quem já tem o número (a chamada de semearDemo). */
export function conferirAceiteNumerico(n: number | undefined, aprovacao: string | undefined): AceiteDePessoasIam | null {
  if (n === undefined) return null;
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("aceitar-pessoas-iam inválido: use um inteiro >= 0");
  const texto = aprovacao?.trim() ?? "";
  if (!texto) throw new Error("passe --aprovacao com a decisão do usuário");
  return { n, aprovacao: texto };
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
  });
}

/** No alvo local a flag não entra. Em produção vale a igualdade exata com N. */
export function aceiteDaExecucao(alvo: "local" | "producao", n: number | undefined, aprovacao: string | undefined): AceiteDePessoasIam | null {
  if (alvo !== "producao") return null;
  return conferirAceiteNumerico(n, aprovacao);
}

/**
 * Nulo = a premissa se sustenta. Texto = o desvio que aborta o seed.
 * Sem a flag, pessoas_com_iam > 0 aborta e contagem 0 segue.
 * Com a flag (só no alvo de produção), qualquer contagem diferente de N aborta, maior ou menor.
 */
export function desvioDaPremissa(lida: PremissaLida, aceite: AceiteDePessoasIam | null = null): string | null {
  if (aceite) {
    if (lida.pessoasComIam !== aceite.n) return `pessoas_com_iam contado=${lida.pessoasComIam} aceitar_pessoas_iam=${aceite.n}`;
  } else if (lida.pessoasComIam > 0) {
    return `pessoa_evento com iam_control_user_id: ${lida.pessoasComIam} (possível dado real)`;
  }
  if (lida.sensivel > 0) return `sensivel tem ${lida.sensivel} linha(s)`;
  if (lida.mensagensEnviadasForaDoSeed > 0) return `mensagens ENVIADAS fora do manifesto: ${lida.mensagensEnviadasForaDoSeed}`;
  if (lida.registroAcaoUsuarioRecente > 0) return `registro_acao de USUARIO recente: ${lida.registroAcaoUsuarioRecente}`;
  return null;
}
