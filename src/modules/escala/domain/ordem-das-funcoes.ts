// Ordem de exibição das funções (ADR 0003). A ordem do array regra_vagas é a de cálculo, não esta.
// TREINADOR entra aqui antes da linha existir em eventos.funcao: sem a linha, a função só não aparece.

export const ORDEM_DAS_FUNCOES = [
  "TREINADOR",
  "PALESTRANTE",
  "COORDENACAO",
  "LIDER_EVENTO",
  "LIDER",
  "DJ",
  "SOCIAL_MEDIA",
  "FOTOGRAFO",
  "STAFF_LIDER",
  "STAFF",
] as const;

export type FuncaoOrdenavel = {
  codigo: string | null;
  nome: string;
};

const POSICAO = new Map<string, number>(ORDEM_DAS_FUNCOES.map((codigo, indice) => [codigo, indice]));
const DEPOIS = ORDEM_DAS_FUNCOES.length;

function posicao(codigo: string | null): number {
  if (codigo === null) return DEPOIS;
  return POSICAO.get(codigo) ?? DEPOIS;
}

const COMPARACAO_PT = { sensitivity: "base" } as const;

/** Códigos da constante na frente. O resto, sem ordem de negócio, pelo nome em pt-BR e depois pelo código. */
export function compararFuncoes(a: FuncaoOrdenavel, b: FuncaoOrdenavel): number {
  const porOrdem = posicao(a.codigo) - posicao(b.codigo);
  if (porOrdem !== 0) return porOrdem;
  const porNome = a.nome.localeCompare(b.nome, "pt-BR", COMPARACAO_PT);
  if (porNome !== 0) return porNome;
  return (a.codigo ?? "").localeCompare(b.codigo ?? "", "pt-BR", COMPARACAO_PT);
}

export function ordenarFuncoes<T extends FuncaoOrdenavel>(funcoes: readonly T[]): T[] {
  return [...funcoes].sort(compararFuncoes);
}

/** Nomes na ordem de exibição, sem repetir o mesmo nome. */
export function nomesNaOrdem(funcoes: readonly FuncaoOrdenavel[]): string[] {
  const nomes: string[] = [];
  for (const funcao of ordenarFuncoes(funcoes)) {
    if (!funcao.nome || nomes.includes(funcao.nome)) continue;
    nomes.push(funcao.nome);
  }
  return nomes;
}

/**
 * Texto da copy e da mensagem. `listar` é `listarEmPortugues` ("A, B e C"), passado pelo fluxo:
 * domain não importa o módulo de comunicação.
 * Vazio quando não há função.
 */
export function juntarFuncoes(funcoes: readonly FuncaoOrdenavel[], listar: (itens: string[]) => string): string | null {
  const nomes = nomesNaOrdem(funcoes);
  return nomes.length === 0 ? null : listar(nomes);
}

/**
 * Contagem por função na ordem de exibição. A mesma função (código e nome) soma. Quem tem mais gente não passa na frente.
 */
export function ordenarContagem(linhas: readonly (FuncaoOrdenavel & { pessoas: number })[]): { funcao: string; pessoas: number }[] {
  const porChave = new Map<string, FuncaoOrdenavel & { pessoas: number }>();
  for (const linha of linhas) {
    const chave = `${linha.codigo ?? ""}\0${linha.nome}`;
    const atual = porChave.get(chave) ?? { codigo: linha.codigo, nome: linha.nome, pessoas: 0 };
    atual.pessoas += linha.pessoas;
    porChave.set(chave, atual);
  }
  return ordenarFuncoes([...porChave.values()]).map(({ nome, pessoas }) => ({ funcao: nome, pessoas }));
}

type LinhaDaEscala = {
  funcao: string | null;
  nomeDaFuncao: string;
  data: string;
  id: string;
};

/** Linhas da escala: função, depois o dia, depois o id. */
export function ordenarLinhasDaEscala<T extends LinhaDaEscala>(linhas: readonly T[]): T[] {
  return [...linhas].sort(
    (a, b) =>
      compararFuncoes({ codigo: a.funcao, nome: a.nomeDaFuncao }, { codigo: b.funcao, nome: b.nomeDaFuncao }) ||
      a.data.localeCompare(b.data) ||
      a.id.localeCompare(b.id),
  );
}
