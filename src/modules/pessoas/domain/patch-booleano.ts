// Grupo A (ADR 0015, em revisão): camiseta, Confronto e CNPJ. O cliente manda só o que mudou, com o valor
// que a tela mostrou (`antes`) e o novo (`depois`). O servidor ignora `antes === depois`.

export const CAMPOS_BOOLEANOS = ["possuiCamiseta", "fezConfronto", "temCnpj"] as const;

export type CampoBooleano = (typeof CAMPOS_BOOLEANOS)[number];

export type AlteracaoDeBooleano = { antes: boolean | null; depois: boolean | null };

export type AlteracaoEfetiva = { campo: CampoBooleano; antes: boolean | null; depois: boolean | null };

const CONHECIDOS = new Set<string>(CAMPOS_BOOLEANOS);

export class CampoDesconhecidoError extends Error {
  constructor(readonly campos: readonly string[]) {
    super("campo desconhecido");
    this.name = "CampoDesconhecidoError";
  }
}

/** Compare-and-set não achou o `antes`: outra gravação chegou antes. O fluxo traduz para 409. */
export class ConflitoDeCadastroError extends Error {
  constructor() {
    super("o cadastro mudou");
    this.name = "ConflitoDeCadastroError";
  }
}

/** Nenhum campo mudou: a transação não grava e não registra. */
export class NadaAlteradoError extends Error {
  constructor(readonly nome: string) {
    super("nada alterado");
    this.name = "NadaAlteradoError";
  }
}

export function corpoVazio(patch: object): boolean {
  return Object.keys(patch).length === 0;
}

/** Texto do 409 nestes três campos (spec de UI, ADR 0015 em revisão). Sem valores. */
export const MENSAGEM_CONFLITO_DO_CADASTRO =
  "Outra pessoa alterou o seu cadastro enquanto você editava, então nada foi salvo. Atualizamos a tela com os dados mais recentes e mantivemos o que você digitou. Confira e salve de novo.";

/** Nomes dos campos em que `antes` e `depois` diferem. Campo fora dos três booleanos é recusado. */
export function alteracoesEfetivas(patch: Partial<Record<CampoBooleano, AlteracaoDeBooleano>>): AlteracaoEfetiva[] {
  const desconhecidos = Object.keys(patch).filter((campo) => !CONHECIDOS.has(campo));
  if (desconhecidos.length > 0) throw new CampoDesconhecidoError(desconhecidos);
  const efetivas: AlteracaoEfetiva[] = [];
  for (const campo of CAMPOS_BOOLEANOS) {
    const alteracao = patch[campo];
    if (!alteracao || alteracao.antes === alteracao.depois) continue;
    efetivas.push({ campo, antes: alteracao.antes, depois: alteracao.depois });
  }
  return efetivas;
}

/** Valor do campo oculto do formulário. `null` não pode ir vazio: o leitor do formulário descarta texto vazio. */
export function codificarBooleano(valor: boolean | null): "true" | "false" | "null" {
  if (valor === true) return "true";
  if (valor === false) return "false";
  return "null";
}
