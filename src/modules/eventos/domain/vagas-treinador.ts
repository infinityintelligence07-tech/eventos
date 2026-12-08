// Texto do campo de vagas de treinador, antes de virar número.
// "12.000" e "1.000" não são mil: o ponto é recusado. Vazio grava nulo.

export const MENSAGEM_VAGAS_TREINADOR = "Use só números inteiros, de 1 a 500, sem ponto nem vírgula.";

const INTEIRO_CURTO = /^\d{1,3}$/;

export function lerVagasTreinador(valor: unknown): { ok: true; valor: number | null } | { ok: false } {
  if (valor === undefined || valor === null) return { ok: true, valor: null };
  if (typeof valor !== "string") return { ok: false };
  const texto = valor.trim();
  if (texto === "") return { ok: true, valor: null };
  if (!INTEIRO_CURTO.test(texto)) return { ok: false };
  const numero = Number(texto);
  if (numero < 1 || numero > 500) return { ok: false };
  return { ok: true, valor: numero };
}
