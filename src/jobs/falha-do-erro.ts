import { sqlstate } from "@/core/db/nova-tentativa";

/** O que vai para `falhas` e para o log. Sem message, detail, hint, where nem stack. */
export type FalhaDoErro = {
  codigo: string;
  constraint: string;
  table?: string;
  column?: string;
};

/** Campo curto do pg na cadeia do erro. Não lê message, detail, hint, where nem stack. */
function campoDoPg(cause: unknown, campo: "constraint" | "table" | "column"): string | undefined {
  const vistos = new Set<unknown>();
  let atual: unknown = cause;
  while (atual && typeof atual === "object" && !vistos.has(atual)) {
    vistos.add(atual);
    const valor = (atual as Record<string, unknown>)[campo];
    if (typeof valor === "string" && valor.length > 0) return valor;
    atual = atual instanceof Error ? atual.cause : (atual as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Nome do erro lançado mais o que `falhaDoErro` já guarda. Sem message, detail, hint, where, stack nem cause.message. */
export function registroDaFalha(cause: unknown): { nome: string } & FalhaDoErro {
  return {
    nome: cause instanceof Error ? cause.name : "desconhecido",
    ...falhaDoErro(cause),
  };
}

/**
 * Erro que o handler entrega ao pg-boss. Os dados são os de `registroDaFalha`.
 * A message é só o código. Sem cause, e o stack é o deste erro, não o do original.
 */
export class FalhaDoJobError extends Error {
  readonly codigo: string;
  readonly constraint: string;
  readonly table?: string;
  readonly column?: string;

  constructor(registro: { nome: string } & FalhaDoErro) {
    super(registro.codigo);
    this.name = registro.nome;
    this.codigo = registro.codigo;
    this.constraint = registro.constraint;
    if (registro.table) this.table = registro.table;
    if (registro.column) this.column = registro.column;
  }
}

/** O handler lança este erro. O pg-boss marca o job como falho, sem o erro original na cadeia. */
export async function executarHandlerDoJob<T>(trabalho: () => Promise<T>): Promise<T> {
  try {
    return await trabalho();
  } catch (cause: unknown) {
    throw new FalhaDoJobError(registroDaFalha(cause));
  }
}

/** Código do pg (ou "desconhecido"), constraint e, quando vierem, table e column. */
export function falhaDoErro(cause: unknown): FalhaDoErro {
  const falha: FalhaDoErro = {
    codigo: sqlstate(cause) ?? "desconhecido",
    constraint: campoDoPg(cause, "constraint") ?? "desconhecida",
  };
  const table = campoDoPg(cause, "table");
  const column = campoDoPg(cause, "column");
  if (table) falha.table = table;
  if (column) falha.column = column;
  return falha;
}
