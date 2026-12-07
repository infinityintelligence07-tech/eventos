// Funções habilitadas por tipo de evento (ADR 0013) e a quantidade de Treinador por evento (ADR 0012).
// A lista é um conjunto: a ordem de tela continua a constante do ADR 0003.
// Sem a lista (a coluna ainda não veio na consulta), o cálculo e o "Adicionar função" ficam como hoje.

export const CODIGO_TREINADOR = "TREINADOR";

/** A vaga de Treinador só nasce neste intervalo. Fora dele, inclusive 0 e vazio, não gera. */
export const MINIMO_VAGAS_TREINADOR = 1;
export const MAXIMO_VAGAS_TREINADOR = 500;

export const ACAO_FUNCOES_DO_TIPO_ALTERADAS = "FUNCOES_DO_TIPO_ALTERADAS";

export const AVISO_AO_DESLIGAR_FUNCAO =
  "As vagas desta função deixam de ser geradas. Vaga já confirmada ou com gente permanece na escala.";

/** O CHECK da 0029 aceita no máximo 80 códigos. */
export const LIMITE_DE_FUNCOES_DO_TIPO = 80;

const CODIGO_DE_FUNCAO = /^[A-Z0-9_]{2,30}$/;

export const MENSAGEM_LISTA_RECUSADA = "A lista de funções não foi aceita. Escolha só funções cadastradas, sem repetir.";

/**
 * O que pode ir para `funcoes_habilitadas`: maiúsculas, sem vazio, sem código inválido e sem repetir.
 * A ordem da primeira ocorrência fica. Passa de 80, o resto sai.
 */
export function normalizarCodigos(codigos: readonly string[]): string[] {
  const depois: string[] = [];
  const vistos = new Set<string>();
  for (const bruto of codigos) {
    const codigo = bruto.trim().toUpperCase();
    if (!CODIGO_DE_FUNCAO.test(codigo) || vistos.has(codigo)) continue;
    vistos.add(codigo);
    depois.push(codigo);
    if (depois.length === LIMITE_DE_FUNCOES_DO_TIPO) break;
  }
  return depois;
}

/** 23514 do CHECK da lista. A mensagem do Postgres fica de fora: ela traz o SQL. */
export function mensagemDaListaRecusada(erro: unknown): string | null {
  return codigoPostgres(erro) === "23514" ? MENSAGEM_LISTA_RECUSADA : null;
}

function codigoPostgres(erro: unknown): string | undefined {
  if (!erro || typeof erro !== "object") return undefined;
  if ("code" in erro && erro.code === "23514") return "23514";
  if ("cause" in erro) return codigoPostgres(erro.cause);
  return undefined;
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

export type FuncoesPreparadas = {
  /** O que será gravado: seleção sem código inativo e sem repetir, na ordem recebida. */
  depois: string[];
  /** O que saiu da lista anterior, inclusive código que ficou inativo. */
  desligadas: string[];
  /** Texto da tela antes de salvar um desligamento. Nulo quando nada sai. */
  aviso: string | null;
};

/**
 * Prepara a gravação. Não olha escala aberta: desligar com escala em montagem não é recusa.
 * Código inativo sai mesmo que a tela ainda o mande.
 */
export function prepararFuncoesDoTipo(
  antes: readonly string[],
  selecionados: readonly string[],
  ativas: readonly string[],
): FuncoesPreparadas {
  const cadastradas = new Set(ativas);
  const depois = normalizarCodigos(selecionados).filter((codigo) => cadastradas.has(codigo));
  const ficaram = new Set(depois);
  const desligadas: string[] = [];
  const jaVistas = new Set<string>();
  for (const codigo of antes) {
    if (jaVistas.has(codigo) || ficaram.has(codigo)) continue;
    jaVistas.add(codigo);
    desligadas.push(codigo);
  }
  return { depois, desligadas, aviso: desligadas.length > 0 ? AVISO_AO_DESLIGAR_FUNCAO : null };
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
