// Funções habilitadas por tipo de evento (ADR 0013) e a quantidade de Treinador por evento (ADR 0012).
// A lista é um conjunto: a ordem de tela continua a constante do ADR 0003.
// Sem a lista (a coluna ainda não veio na consulta), o cálculo e o "Adicionar função" ficam como hoje.

export const CODIGO_TREINADOR = "TREINADOR";

/** A vaga de Treinador só nasce neste intervalo. Fora dele, inclusive 0 e vazio, não gera. */
export const MINIMO_VAGAS_TREINADOR = 1;
export const MAXIMO_VAGAS_TREINADOR = 500;

export const ACAO_FUNCOES_DO_TIPO_ALTERADAS = "FUNCOES_DO_TIPO_ALTERADAS";
export const ACAO_FUNCOES_DO_TIPO_RECUSADAS = "FUNCOES_DO_TIPO_RECUSADAS";

export const AVISO_AO_DESLIGAR_FUNCAO =
  "As vagas desta função deixam de ser geradas. Vaga já confirmada ou com gente permanece na escala.";

/** O CHECK da 0029 aceita no máximo 80 códigos. */
export const LIMITE_DE_FUNCOES_DO_TIPO = 80;

const CODIGO_DE_FUNCAO = /^[A-Z0-9_]{2,30}$/;
const NOME_DO_CHECK_DA_LISTA = "tipo_evento_funcoes_habilitadas_check";

export const MENSAGEM_LISTA_RECUSADA = "Não foi possível gravar a lista. Recarregue a página e tente de novo.";

/** Contagens da recusa. Sem os códigos e sem dado pessoal: o registro é imutável. */
export type ContagemDaRecusa = {
  recebidos: number;
  unicos: number;
  invalidos: number;
  inativos: number;
  acimaDoLimite: number;
};

/**
 * Trim, maiúsculas e dedup, em silêncio. Código fora do CHECK fica contado em `invalidos` e fora de `depois`.
 * Não corta em 80: passar do limite é recusa, não descarte.
 */
export function normalizarCodigos(codigos: readonly string[]): { depois: string[]; recebidos: number; unicos: number; invalidos: number } {
  const depois: string[] = [];
  const vistos = new Set<string>();
  let invalidos = 0;
  for (const bruto of codigos) {
    const codigo = bruto.trim().toUpperCase();
    if (vistos.has(codigo)) continue;
    vistos.add(codigo);
    if (!CODIGO_DE_FUNCAO.test(codigo)) {
      invalidos += 1;
      continue;
    }
    depois.push(codigo);
  }
  return { depois, recebidos: codigos.length, unicos: vistos.size, invalidos };
}

/** Só o CHECK `tipo_evento_funcoes_habilitadas_check`. Outro 23514 segue para a mensagem genérica. */
export function mensagemDaListaRecusada(erro: unknown): string | null {
  return violaOCheckDaLista(erro) ? MENSAGEM_LISTA_RECUSADA : null;
}

function violaOCheckDaLista(erro: unknown): boolean {
  if (!erro || typeof erro !== "object") return false;
  if ("constraint" in erro && erro.constraint === NOME_DO_CHECK_DA_LISTA) return true;
  if ("message" in erro && typeof erro.message === "string" && erro.message.includes(NOME_DO_CHECK_DA_LISTA)) return true;
  if ("cause" in erro) return violaOCheckDaLista(erro.cause);
  return false;
}

/** A gravação recusou a lista antes do UPDATE. A transação que só registrou a recusa já commitou. */
export class ListaDeFuncoesRecusadaError extends Error {
  constructor() {
    super(MENSAGEM_LISTA_RECUSADA);
    this.name = "ListaDeFuncoesRecusadaError";
  }
}

export type ContextoDasVagas = {
  /** Códigos do tipo. Array vazio desliga todas. Ausente: a consulta ainda não leu a coluna. */
  funcoesHabilitadas?: readonly string[];
  /** Valor gravado em `evento.vagas_treinador`. Não é apagado quando a função sai do tipo. */
  vagasTreinador?: number | null;
};

/** Inteiro de 1 a 500. Qualquer outro valor não vira vaga. */
export function vagasDeTreinador(valor: number | null | undefined): number | null {
  if (typeof valor !== "number" || !Number.isInteger(valor)) return null;
  if (valor < MINIMO_VAGAS_TREINADOR || valor > MAXIMO_VAGAS_TREINADOR) return null;
  return valor;
}

export function treinadorHabilitado(funcoesHabilitadas: readonly string[]): boolean {
  return funcoesHabilitadas.includes(CODIGO_TREINADOR);
}

/**
 * Com Treinador desligado a tela não mostra o campo e não manda número novo.
 * O que já está gravado permanece.
 */
export function vagasTreinadorGravadas(habilitado: boolean, atual: number | null, entrada: number | null): number | null {
  return habilitado ? entrada : atual;
}

/**
 * O campo escondido não vem no formulário (`informado` falso): o gravado fica.
 * Campo visível e vazio grava nulo. Desligado, mesmo que o formulário mande número, o gravado fica.
 */
export function vagasTreinadorDaTela(habilitado: boolean, atual: number | null, informado: boolean, entrada: number | null): number | null {
  if (!habilitado || !informado) return atual;
  return entrada;
}

/** A lista que a consulta já trouxe. Sem ela, o chamador segue no cálculo de hoje. */
export function contextoDasVagas(origem: {
  funcoesHabilitadas?: readonly string[];
  vagasTreinador?: number | null;
}): ContextoDasVagas | undefined {
  if (origem.funcoesHabilitadas === undefined) return undefined;
  return { funcoesHabilitadas: origem.funcoesHabilitadas, vagasTreinador: origem.vagasTreinador ?? null };
}

/** Interseção das funções ativas com a lista do tipo, na ordem em que as ativas chegaram (ADR 0003). */
export function funcoesParaAdicionar<T extends { codigo: string }>(ativas: readonly T[], habilitadas: readonly string[]): T[] {
  const permitidas = new Set(habilitadas);
  return ativas.filter((funcao) => permitidas.has(funcao.codigo));
}

/** O servidor recusa `funcaoId` cujo código não está na lista. Lista vazia não libera ninguém. */
export function funcaoPermitidaNoTipo(codigo: string, habilitadas: readonly string[]): boolean {
  return habilitadas.includes(codigo);
}

export type FuncoesPreparadas =
  | {
      ok: true;
      /** O que será gravado: trim, maiúsculas e sem repetir, na ordem da primeira ocorrência. */
      depois: string[];
      /** O que saiu da lista anterior. Código inativo que a líder não reenviou também sai. */
      desligadas: string[];
      /** Texto da tela antes de salvar um desligamento. Nulo quando nada sai. */
      aviso: string | null;
    }
  | { ok: false; contagem: ContagemDaRecusa };

/**
 * Prepara a gravação. Lista vazia escolhida pela líder permanece válida.
 * Código inválido, código inativo, mais de 80 únicos ou lista só de lixo recusam, sem gravar.
 * Desligar com escala em montagem não é recusa.
 */
export function prepararFuncoesDoTipo(
  antes: readonly string[],
  selecionados: readonly string[],
  ativas: readonly string[],
): FuncoesPreparadas {
  const normal = normalizarCodigos(selecionados);
  const cadastradas = new Set(ativas);
  const inativos = normal.depois.filter((codigo) => !cadastradas.has(codigo));
  const contagem: ContagemDaRecusa = {
    recebidos: normal.recebidos,
    unicos: normal.unicos,
    invalidos: normal.invalidos,
    inativos: inativos.length,
    acimaDoLimite: Math.max(0, normal.depois.length - LIMITE_DE_FUNCOES_DO_TIPO),
  };
  if (contagem.invalidos > 0 || contagem.inativos > 0 || contagem.acimaDoLimite > 0) return { ok: false, contagem };

  const depois = normal.depois;
  const ficaram = new Set(depois);
  const desligadas: string[] = [];
  const jaVistas = new Set<string>();
  for (const codigo of antes) {
    if (jaVistas.has(codigo) || ficaram.has(codigo)) continue;
    jaVistas.add(codigo);
    desligadas.push(codigo);
  }
  return { ok: true, depois, desligadas, aviso: desligadas.length > 0 ? AVISO_AO_DESLIGAR_FUNCAO : null };
}

/** Trilha da recusa: só as contagens. */
export function registroDaRecusa(contagem: ContagemDaRecusa): {
  entidade: "TIPO_EVENTO";
  acao: typeof ACAO_FUNCOES_DO_TIPO_RECUSADAS;
  dados: ContagemDaRecusa;
} {
  return {
    entidade: "TIPO_EVENTO",
    acao: ACAO_FUNCOES_DO_TIPO_RECUSADAS,
    dados: {
      recebidos: contagem.recebidos,
      unicos: contagem.unicos,
      invalidos: contagem.invalidos,
      inativos: contagem.inativos,
      acimaDoLimite: contagem.acimaDoLimite,
    },
  };
}

/** `registro_acao`: entidade que já existe e a ação nova, com a lista anterior e a nova. */
export function registroDasFuncoesDoTipo(antes: readonly string[], depois: readonly string[]): {
  entidade: "TIPO_EVENTO";
  acao: typeof ACAO_FUNCOES_DO_TIPO_ALTERADAS;
  dados: { antes: string[]; depois: string[] };
} {
  return {
    entidade: "TIPO_EVENTO",
    acao: ACAO_FUNCOES_DO_TIPO_ALTERADAS,
    dados: { antes: [...antes], depois: [...depois] },
  };
}
