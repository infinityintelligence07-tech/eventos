export type NomesDoPeriodo = { inicio: string; fim: string };

export const NOMES_PADRAO_DO_PERIODO: NomesDoPeriodo = { inicio: "inicio", fim: "fim" };

/** Só devolve o que cabe num campo oculto: texto curto, chave simples, e nunca as próprias datas (senão duplicam). */
export function parametrosOcultosDoSeletor(preservar: Record<string, string | string[] | undefined> | undefined, nomes: NomesDoPeriodo): { nome: string; valor: string }[] {
  if (!preservar) return [];
  const pulados = new Set([nomes.inicio, nomes.fim]);
  return Object.entries(preservar).flatMap(([nome, valor]) => {
    if (pulados.has(nome) || !/^[A-Za-z][A-Za-z0-9_-]{0,40}$/.test(nome)) return [];
    if (typeof valor !== "string") return [];
    const texto = valor.trim();
    if (!texto || texto.length > 80) return [];
    return [{ nome, valor: texto }];
  });
}
