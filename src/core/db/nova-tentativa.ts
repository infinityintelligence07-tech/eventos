// 40P01 deadlock e 55P03 lock_not_available: a transação inteira já foi desfeita.
// Uma nova tentativa refaz o trabalho do zero. Qualquer outro código sobe na hora.

const COM_NOVA_TENTATIVA = new Set(["40P01", "55P03"]);

/** Primeiro SQLSTATE da cadeia (o Drizzle guarda o do Postgres na causa). Não lê a mensagem. */
export function sqlstate(cause: unknown): string | undefined {
  const vistos = new Set<unknown>();
  let atual: unknown = cause;
  while (atual && typeof atual === "object" && !vistos.has(atual)) {
    vistos.add(atual);
    const codigo = (atual as { code?: unknown }).code;
    if (typeof codigo === "string" && /^[0-9A-Z]{5}$/.test(codigo)) return codigo;
    atual = atual instanceof Error ? atual.cause : (atual as { cause?: unknown }).cause;
  }
  return undefined;
}

export class TentativaEsgotadaError extends Error {
  constructor(readonly codigo: string) {
    super(`não foi possível concluir depois de uma nova tentativa (${codigo})`);
    this.name = "TentativaEsgotadaError";
  }
}

/** No máximo uma nova tentativa, só para 40P01 e 55P03. A segunda falha sobe sem a mensagem do banco. */
export async function executarComUmaNovaTentativa<T>(trabalho: () => Promise<T>): Promise<T> {
  try {
    return await trabalho();
  } catch (erro: unknown) {
    const codigo = sqlstate(erro);
    if (!codigo || !COM_NOVA_TENTATIVA.has(codigo)) throw erro;
    try {
      return await trabalho();
    } catch (deNovo: unknown) {
      throw new TentativaEsgotadaError(sqlstate(deNovo) ?? codigo);
    }
  }
}
