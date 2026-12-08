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
 * Nulo = a premissa se sustenta. Texto = o desvio que aborta o seed.
 * O e-mail fora de .test/.invalid/.example não entra: o sync grava o e-mail que o IAM mandou
 * (colaboradores-repository), e a base inventada de hoje pode ter esse e-mail sem ser staff sincronizada.
 * O sinal que prova o sync é pessoas_com_iam.
 */
export function desvioDaPremissa(lida: PremissaLida): string | null {
  if (lida.pessoasComIam > 0) return `pessoa_evento com iam_control_user_id: ${lida.pessoasComIam} (possível dado real)`;
  if (lida.sensivel > 0) return `sensivel tem ${lida.sensivel} linha(s)`;
  if (lida.mensagensEnviadasForaDoSeed > 0) return `mensagens ENVIADAS fora do manifesto: ${lida.mensagensEnviadasForaDoSeed}`;
  if (lida.registroAcaoUsuarioRecente > 0) return `registro_acao de USUARIO recente: ${lida.registroAcaoUsuarioRecente}`;
  return null;
}
