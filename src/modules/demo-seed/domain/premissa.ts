/** Ações de usuário mais novas que isto, fora do próprio seed, contradizem "sem dado real". */
export const DIAS_DE_USUARIO_RECENTE = 30;

export type PremissaLida = {
  sensivel: number;
  mensagensEnviadasForaDoSeed: number;
  registroAcaoUsuarioRecente: number;
};

/** Nulo = a premissa se sustenta. Texto = o desvio que aborta o seed. */
export function desvioDaPremissa(lida: PremissaLida): string | null {
  if (lida.sensivel > 0) return `sensivel tem ${lida.sensivel} linha(s)`;
  if (lida.mensagensEnviadasForaDoSeed > 0) return `mensagens ENVIADAS fora do manifesto: ${lida.mensagensEnviadasForaDoSeed}`;
  if (lida.registroAcaoUsuarioRecente > 0) return `registro_acao de USUARIO recente: ${lida.registroAcaoUsuarioRecente}`;
  return null;
}
