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
