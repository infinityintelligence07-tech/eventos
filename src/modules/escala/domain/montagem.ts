import { quantidadeDe } from "@/app/(time)/_componentes/ui/formatos";

import { type ContextoDasVagas } from "./funcoes-habilitadas";
import { compararFuncoes } from "./ordem-das-funcoes";
import { conferirEnvio, type ConferenciaDoEnvio, type MotivoDaPendencia, motivoDaPendencia } from "./status-escala";
import type { StatusConvocacao } from "./convite";
import {
  calcularVagas,
  contarApoioEscalado,
  type ConvocacaoContavel,
  type DadosDoEvento,
  type EscaladosNoEvento,
  escaladosDe,
  funcoesDoApoioEscalado,
  RegraVagasInvalidaError,
  type ResultadoVagas,
  staffDescontaApoio,
} from "./vagas";

// O que a Montar escala (e o Resumo do evento) mostram sobre as vagas: "sugerido N" pela regra,
// número confirmado, funções digitadas ainda sem número e o que impede o envio para aprovação.

export type LinhaDaMontagem = {
  id: string;
  /** Código da função (nulo em linhas antigas do GH, por cargo). */
  funcao: string | null;
  nomeDaFuncao: string;
  data: string;
  quantidade: number;
  origem: "REGRA" | "MANUAL";
  confirmada: boolean;
  ativas: number;
  /**
   * Pessoas ativas nesta função. Quem está em duas funções aparece nas duas listas: o total de pessoas
   * distinto sai de `contarPessoas`. Ausente quando a leitura não trouxe os ids (o total fica nulo).
   */
  pessoaIds?: readonly string[];
  /**
   * Pessoas com convocação ACEITA nesta função. O desconto de Staff só lê daqui.
   * Ausente quando a consulta não separou a escala final (a sugestão de Staff fica pendente).
   */
  aceitaIds?: readonly string[];
};

export type LinhaResumida = LinhaDaMontagem & {
  /** Pela regra do tipo, calculado agora. Nulo em linha manual, função digitada ou sem dado. */
  sugerido: number | null;
  digitada: boolean;
};

export type ResumoDaMontagem = {
  linhas: LinhaResumida[];
  /**
   * Funções da regra sem linha, ou Staff com fórmula e sem sugestão mesmo com a linha já criada.
   * Staff digitado não entra aqui quando a linha existe: a linha diz "sem sugestão".
   */
  pendencias: { funcao: string; nomeDaFuncao: string; motivo: MotivoDaPendencia }[];
  /** Pessoas e funções que o desconto de Staff usou. Nulo sem desconto ou sem ninguém no apoio. */
  descontoDoStaff: { pessoas: number; funcoes: readonly string[] } | null;
  /** Linhas confirmadas cujo número ficou diferente da sugestão (público, fila ou apoio escalado mudou). */
  sugestoesMudadas: { nomeDaFuncao: string; sugerido: number; confirmado: number }[];
  vagas: number;
  /** Vagas ocupadas, somadas por função. Quem está em duas funções ocupa duas. */
  preenchidas: number;
  /** Pessoas diferentes na escala. Quem está em duas funções conta uma. Nulo se as linhas não trouxeram os ids. */
  pessoas: number | null;
  vagasAbertas: number;
  envio: ConferenciaDoEnvio;
  semRegra: boolean;
  regraInvalida: string[] | null;
};

/** Pessoas diferentes. O mesmo id em duas funções conta uma vez. */
export function contarPessoas(pessoaIds: readonly string[]): number {
  return new Set(pessoaIds).size;
}

export const DICA_DA_CONTAGEM = "Quem está em duas funções preenche as duas vagas e conta uma vez no total de pessoas.";

/** "1 pessoa" ou "N pessoas", com milhar pt-BR. Zero não vira segmento: a tela omite. */
export function textoDePessoas(quantidade: number): string | null {
  if (quantidade <= 0) return null;
  return quantidade === 1 ? "1 pessoa" : `${quantidade.toLocaleString("pt-BR")} pessoas`;
}

/** A dica só existe quando os dois números divergem. Sem a conta de pessoas, não há o que explicar. */
export function dicaDaContagem(pessoas: number | null, preenchidas: number): string | undefined {
  return pessoas !== null && pessoas !== preenchidas ? DICA_DA_CONTAGEM : undefined;
}

/** Resumo da barra: vagas preenchidas, pessoas (se houver) e funções sem número. */
export function resumoDaBarra(resumo: Pick<ResumoDaMontagem, "preenchidas" | "vagas" | "pessoas">, semConfirmar: number): string {
  const pessoas = resumo.pessoas === null ? null : textoDePessoas(resumo.pessoas);
  const partes = [`${quantidadeDe(resumo.preenchidas, resumo.vagas, "vagas")} preenchidas`];
  if (pessoas) partes.push(pessoas);
  if (semConfirmar > 0) partes.push(semConfirmar === 1 ? "1 função sem número confirmado" : `${semConfirmar.toLocaleString("pt-BR")} funções sem número confirmado`);
  return partes.join(" · ");
}

function calcular(
  regra: unknown,
  dados: DadosDoEvento,
  escalados: EscaladosNoEvento | undefined,
  contexto?: ContextoDasVagas,
): { resultado: ResultadoVagas; erros: string[] | null } {
  try {
    return { resultado: calcularVagas(regra, dados, escalados, contexto), erros: null };
  } catch (cause: unknown) {
    if (cause instanceof RegraVagasInvalidaError) return { resultado: { vagas: [], pendencias: [] }, erros: cause.erros };
    throw cause;
  }
}

/**
 * Os aceitos já vêm na consulta das linhas (filtro SQL `status = 'ACEITA'`), no mesmo comando
 * dos ids do total de pessoas. Sem esse campo, Staff fica pendente: usar os ids ativos esconderia
 * sugerida e convidada como se estivessem na escala final. Escala sem linha não tem ninguém aceito.
 */
function convocacoesDasLinhas(linhas: readonly LinhaDaMontagem[]): ConvocacaoContavel[] | undefined {
  if (linhas.length === 0) return [];
  if (!linhas.some((linha) => linha.aceitaIds !== undefined)) return undefined;
  return linhas.flatMap((linha) =>
    (linha.aceitaIds ?? []).map((pessoaId) => ({
      pessoaId,
      funcao: linha.funcao ?? "",
      status: "ACEITA" as StatusConvocacao,
    })),
  );
}

function escaladosDasLinhas(linhas: readonly LinhaDaMontagem[]): EscaladosNoEvento | undefined {
  const convocacoes = convocacoesDasLinhas(linhas);
  return convocacoes === undefined ? undefined : escaladosDe(convocacoes);
}

export function resumoDaMontagem(
  regra: unknown,
  dados: DadosDoEvento,
  linhas: readonly LinhaDaMontagem[],
  nomeDaFuncao: (codigo: string) => string,
  contexto?: ContextoDasVagas,
): ResumoDaMontagem {
  const { resultado, erros } = calcular(regra, dados, escaladosDasLinhas(linhas), contexto);
  const sugeridas = new Map(resultado.vagas.map((vaga) => [vaga.funcao, vaga.quantidade]));
  const digitadas = new Set(resultado.pendencias.filter((pendencia) => "digitar" in pendencia).map((pendencia) => pendencia.funcao));
  const comLinha = new Set(linhas.map((linha) => linha.funcao));

  const resumidas = linhas.map((linha): LinhaResumida => {
    const daRegra = linha.origem === "REGRA" && linha.funcao !== null;
    return {
      ...linha,
      sugerido: daRegra ? (sugeridas.get(linha.funcao!) ?? null) : null,
      digitada: daRegra && digitadas.has(linha.funcao!),
    };
  });

  // A regra calcula na ordem do array; a tela mostra na ordem de produto.
  const pendencias = resultado.pendencias
    .filter((pendencia) => {
      if (!comLinha.has(pendencia.funcao)) return true;
      const linha = resumidas.find((item) => item.funcao === pendencia.funcao && item.origem === "REGRA");
      return pendencia.funcao === "STAFF" && linha !== undefined && linha.sugerido === null && !linha.digitada;
    })
    .map((pendencia) => ({ funcao: pendencia.funcao, nomeDaFuncao: nomeDaFuncao(pendencia.funcao), motivo: motivoDaPendencia(pendencia) }))
    .sort((a, b) => compararFuncoes({ codigo: a.funcao, nome: a.nomeDaFuncao }, { codigo: b.funcao, nome: b.nomeDaFuncao }));

  const convocacoes = convocacoesDasLinhas(linhas);
  const pessoasDoApoio = convocacoes === undefined ? 0 : contarApoioEscalado(convocacoes);
  const descontoDoStaff =
    convocacoes !== undefined && staffDescontaApoio(regra) && pessoasDoApoio > 0
      ? { pessoas: pessoasDoApoio, funcoes: funcoesDoApoioEscalado(convocacoes).map((codigo) => nomeDaFuncao(codigo)) }
      : null;

  const sugestoesMudadas = resumidas.flatMap((linha) =>
    linha.confirmada && linha.sugerido !== null && linha.sugerido !== linha.quantidade
      ? [{ nomeDaFuncao: linha.nomeDaFuncao, sugerido: linha.sugerido, confirmado: linha.quantidade }]
      : [],
  );

  const vagas = linhas.reduce((soma, linha) => soma + linha.quantidade, 0);
  const preenchidas = linhas.reduce((soma, linha) => soma + Math.min(linha.ativas, linha.quantidade), 0);
  const informouPessoas = linhas.some((linha) => linha.pessoaIds !== undefined);
  const pessoas = informouPessoas ? contarPessoas(linhas.flatMap((linha) => linha.pessoaIds ?? [])) : null;

  return {
    linhas: resumidas,
    pendencias,
    descontoDoStaff,
    sugestoesMudadas,
    vagas,
    preenchidas,
    pessoas,
    vagasAbertas: vagas - preenchidas,
    envio: conferirEnvio(
      linhas.map((linha) => ({ ...linha, funcao: linha.funcao ?? linha.id })),
      pendencias,
    ),
    semRegra: erros === null && resultado.vagas.length === 0 && resultado.pendencias.length === 0,
    regraInvalida: erros,
  };
}
