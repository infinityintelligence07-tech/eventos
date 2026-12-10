import { z } from "zod";

import type { StatusConvocacao } from "./convite";
import { CODIGO_TREINADOR, type ContextoDasVagas, vagasDeTreinador } from "./funcoes-habilitadas";
import {
  avaliarFormula,
  compilarFormula,
  type Expressao,
  FormulaInvalidaError,
  VariavelAusenteError,
  variaveisDaFormula,
} from "./formula";

// Gera as vagas da escala a partir de `tipo_evento.regra_vagas`.
// Ex.: Confronto com 300 alunos e 90 na fila -> LIDER 12, PAI_MAE 6, DJ 1...
// Uma fórmula pode usar a quantidade de uma função anterior ("2 * STAFF_LIDER").

/** Dados do evento que as fórmulas podem usar. */
export const VARIAVEIS_DO_EVENTO = ["expectativa_publico", "pessoas_na_fila"] as const;
export type VariavelDoEvento = (typeof VARIAVEIS_DO_EVENTO)[number];
export type DadosDoEvento = Partial<Record<VariavelDoEvento, number | null>>;

/**
 * Dados do evento para as fórmulas. A fila é metade do público (fração sobe) enquanto ninguém
 * digita outro número no evento; sem público, continua sem fila e a função fica pendente.
 */
export function filaPresumida(expectativaPublico: number | null): number | null {
  return expectativaPublico === null ? null : Math.ceil(expectativaPublico / 2);
}

export function dadosParaVagas(evento: { expectativaPublico: number | null; pessoasNaFila: number | null }): DadosDoEvento {
  return {
    expectativa_publico: evento.expectativaPublico,
    pessoas_na_fila: evento.pessoasNaFila ?? filaPresumida(evento.expectativaPublico),
  };
}

const CODIGO_DE_FUNCAO = /^[A-Z0-9_]{2,30}$/;
const PREFIXO_ESCALADOS = "escalados_";

const codigoFuncao = z.string().regex(CODIGO_DE_FUNCAO, "código de função em MAIÚSCULAS");

/**
 * Funções de apoio que a sugestão de STAFF desconta. A fórmula gravada não muda:
 * o desconto acontece depois de avaliá-la.
 */
export const FUNCOES_DE_APOIO = ["DJ", "FOTOGRAFO", "SOCIAL_MEDIA", "PALESTRANTE"] as const;
export type FuncaoDeApoio = (typeof FUNCOES_DE_APOIO)[number];

export const TEXTO_DO_DESCONTO_DE_STAFF =
  "No evento, a sugestão de Staff ainda desconta quem já está escalado como DJ, fotógrafo, social media ou palestrante. A mesma pessoa em duas dessas funções conta uma vez. A sugestão não fica abaixo de 0.";

export const TEXTO_SEM_DESCONTO_DE_STAFF = "Definido em cada evento: não desconta quem já está escalado.";

const statusDaConvocacao = z.enum(["SUGERIDA", "CONVIDADA", "ACEITA", "RECUSADA", "CANCELADA"]);

/** O que a consulta da escala entrega para o domínio contar. Validado na borda do repositório. */
export const convocacaoContavelSchema = z
  .object({
    pessoaId: z.string().min(1),
    funcao: z.string().min(1),
    status: statusDaConvocacao,
  })
  .strict();

export type ConvocacaoContavel = { pessoaId: string; funcao: string; status: StatusConvocacao };

export const convocacoesContaveisSchema = z.array(convocacaoContavelSchema);

export type EscaladosNoEvento = {
  /** Pessoas distintas com convocação ativa em DJ, fotógrafo, social media ou palestrante. */
  apoio: number;
  /** Código da função → pessoas distintas ativas nela. Chave ausente é variável ausente na fórmula. */
  porFuncao: Readonly<Record<string, number>>;
};

const escaladosSchema = z
  .object({
    apoio: z.number().int().min(0),
    porFuncao: z.record(z.string().regex(CODIGO_DE_FUNCAO), z.number().int().min(0)),
  })
  .strict();

export function variavelDeEscalados(nome: string): boolean {
  if (!nome.startsWith(PREFIXO_ESCALADOS)) return false;
  return CODIGO_DE_FUNCAO.test(nome.slice(PREFIXO_ESCALADOS.length));
}

function ehApoio(codigo: string): codigo is FuncaoDeApoio {
  return (FUNCOES_DE_APOIO as readonly string[]).includes(codigo);
}

/** Escala final: só quem aceitou. Sugerida e convidada ainda não descontam Staff. */
function naEscalaFinal(status: StatusConvocacao): boolean {
  return status === "ACEITA";
}

/**
 * Quantas pessoas o desconto de Staff tira. Único ponto desta conta.
 *
 * Escolha provisória: pessoas distintas, não a soma das funções. Ana aceita como DJ e
 * fotógrafa conta 1. Se o produto passar a somar as funções, a mudança fica só aqui.
 * Só entra status ACEITA.
 */
export function contarApoioEscalado(convocacoes: readonly ConvocacaoContavel[]): number {
  const pessoas = new Set<string>();
  for (const convocacao of convocacoes) {
    if (!ehApoio(convocacao.funcao) || !naEscalaFinal(convocacao.status)) continue;
    pessoas.add(convocacao.pessoaId);
  }
  return pessoas.size;
}

/** Funções de apoio com alguém aceito. O número de pessoas não é calculado aqui. */
export function funcoesDoApoioEscalado(convocacoes: readonly ConvocacaoContavel[]): FuncaoDeApoio[] {
  return FUNCOES_DE_APOIO.filter((funcao) => convocacoes.some((item) => item.funcao === funcao && naEscalaFinal(item.status)));
}

/** Mapa do motor. As quatro funções de apoio entram com zero quando ninguém está nelas. */
export function escaladosDe(convocacoes: readonly ConvocacaoContavel[]): EscaladosNoEvento {
  const porFuncao = new Map<string, Set<string>>();
  for (const funcao of FUNCOES_DE_APOIO) porFuncao.set(funcao, new Set());
  for (const convocacao of convocacoes) {
    if (!CODIGO_DE_FUNCAO.test(convocacao.funcao)) continue;
    const pessoas = porFuncao.get(convocacao.funcao) ?? new Set<string>();
    porFuncao.set(convocacao.funcao, pessoas);
    if (!naEscalaFinal(convocacao.status)) continue;
    pessoas.add(convocacao.pessoaId);
  }
  const mapa: Record<string, number> = {};
  for (const [funcao, pessoas] of porFuncao) mapa[funcao] = pessoas.size;
  return { apoio: contarApoioEscalado(convocacoes), porFuncao: mapa };
}

function citaEscalados(expressao: Expressao): boolean {
  for (const nome of variaveisDaFormula(expressao)) {
    if (variavelDeEscalados(nome)) return true;
  }
  return false;
}

/** A fórmula personalizada já desconta sozinha quando cita `escalados_`. Fórmula inválida não cita. */
export function formulaCitaEscalados(formula: string): boolean {
  try {
    return citaEscalados(compilarFormula(formula));
  } catch (cause: unknown) {
    if (cause instanceof FormulaInvalidaError) return false;
    throw cause;
  }
}

/** Staff com número calculado leva o desconto, menos quando a própria fórmula já cita escalados_. */
export function staffDescontaApoio(regra: unknown): boolean {
  let compiladas: FuncaoCompilada[];
  try {
    compiladas = compilarRegraVagas(regra);
  } catch (cause: unknown) {
    if (cause instanceof RegraVagasInvalidaError) return false;
    throw cause;
  }
  const staff = compiladas.find((item) => item.funcao === "STAFF");
  if (!staff || "digitado" in staff) return false;
  if ("expressao" in staff && citaEscalados(staff.expressao)) return false;
  return true;
}

const regraFuncaoSchema = z.union([
  z.object({ funcao: codigoFuncao, fixo: z.number().int().min(0) }).strict(),
  z.object({ funcao: codigoFuncao, formula: z.string().min(1) }).strict(),
  // Sem número na regra: quem monta a escala digita em cada evento (ex.: Staff do Confronto).
  z.object({ funcao: codigoFuncao, digitado: z.literal(true) }).strict(),
]);

const regraVagasSchema = z
  .object({ funcoes: z.array(regraFuncaoSchema).default([]) })
  .strict();

export type RegraVagas = z.infer<typeof regraVagasSchema>;

export type FuncaoCompilada =
  | { funcao: string; fixo: number }
  | { funcao: string; expressao: Expressao }
  | { funcao: string; digitado: true };

export type Vaga = { funcao: string; quantidade: number };
/** Falta um dado do evento (`variavel`) ou a função é digitada em cada evento (`digitar`). */
export type Pendencia = { funcao: string; variavel: string } | { funcao: string; digitar: true };
export type ResultadoVagas = { vagas: Vaga[]; pendencias: Pendencia[] };

export class RegraVagasInvalidaError extends Error {
  constructor(readonly erros: string[]) {
    super(`Regra de vagas inválida: ${erros.join("; ")}`);
    this.name = "RegraVagasInvalidaError";
  }
}

/** Valida e compila a regra. Os erros servem para a tela de configurações. */
export function compilarRegraVagas(json: unknown): FuncaoCompilada[] {
  const leitura = regraVagasSchema.safeParse(json ?? {});
  if (!leitura.success) {
    throw new RegraVagasInvalidaError(
      leitura.error.issues.map((issue) => `${issue.path.join(".") || "regra"}: ${issue.message}`),
    );
  }

  const erros: string[] = [];
  const conhecidas = new Set<string>(VARIAVEIS_DO_EVENTO);
  const compiladas: FuncaoCompilada[] = [];

  for (const regra of leitura.data.funcoes) {
    if (conhecidas.has(regra.funcao)) {
      erros.push(`${regra.funcao}: função repetida ou com nome de variável do evento`);
      continue;
    }

    if ("fixo" in regra) {
      compiladas.push({ funcao: regra.funcao, fixo: regra.fixo });
    } else if ("digitado" in regra) {
      compiladas.push({ funcao: regra.funcao, digitado: true });
    } else {
      try {
        const expressao = compilarFormula(regra.formula);
        const desconhecidas = [...variaveisDaFormula(expressao)].filter(
          (nome) => !conhecidas.has(nome) && !variavelDeEscalados(nome),
        );
        if (desconhecidas.length > 0) {
          erros.push(
            `${regra.funcao}: usa ${desconhecidas.join(", ")}, que não é dado do evento nem função anterior`,
          );
        }
        compiladas.push({ funcao: regra.funcao, expressao });
      } catch (cause: unknown) {
        if (!(cause instanceof FormulaInvalidaError)) {
          throw cause;
        }
        erros.push(`${regra.funcao}: ${cause.message}`);
      }
    }
    conhecidas.add(regra.funcao);
  }

  if (erros.length > 0) {
    throw new RegraVagasInvalidaError(erros);
  }
  return compiladas;
}

/**
 * Calcula as vagas. Se faltar um dado do evento (ex.: pessoas na fila ainda não informadas),
 * a função entra em `pendencias` e quem depende dela também, em vez de gerar 0 vagas.
 *
 * `escalados` é quem já está na escala. Sem ele, Staff com número calculado fica pendente:
 * zero escondido esconderia uma consulta que esqueceu o mapa. Com ele, a sugestão de Staff
 * (e só Staff) é a fórmula atual menos as pessoas distintas no apoio, com piso zero.
 * Staff digitado não muda. Fórmula de Staff que já cita `escalados_` também não desconta de novo.
 *
 * `contexto.funcoesHabilitadas`, quando a consulta já trouxe a lista do tipo, tira da geração a função
 * que não está nela. O valor continua disponível para a fórmula seguinte. Treinador não sai da regra:
 * a vaga dele é `vagasTreinador`, de 1 a 500, e só se o tipo contém TREINADOR.
 */
export function calcularVagas(
  regra: unknown,
  dados: DadosDoEvento,
  escalados?: EscaladosNoEvento,
  contexto?: ContextoDasVagas,
): ResultadoVagas {
  const lidos = lerEscalados(escalados);
  const vagas: Vaga[] = [];
  const pendencias: Pendencia[] = [];
  // Inclui a função que não entra na geração: quem depende dela herda a mesma variável.
  const acompanhadas: Pendencia[] = [];
  const valores: Record<string, number | null | undefined> = { ...dados };
  if (lidos) {
    for (const [codigo, quantidade] of Object.entries(lidos.porFuncao)) {
      valores[`${PREFIXO_ESCALADOS}${codigo}`] = quantidade;
    }
  }

  const filtra = contexto?.funcoesHabilitadas !== undefined;
  const habilitadas = new Set(contexto?.funcoesHabilitadas ?? []);
  const publica = (codigo: string): boolean => !filtra || (codigo !== CODIGO_TREINADOR && habilitadas.has(codigo));
  const anotar = (pendencia: Pendencia): void => {
    acompanhadas.push(pendencia);
    if (publica(pendencia.funcao)) pendencias.push(pendencia);
  };
  const variavelHerdada = (nome: string): string => {
    const origem = acompanhadas.find((pendencia) => pendencia.funcao === nome);
    return origem && "variavel" in origem ? origem.variavel : nome;
  };
  let vagaDeTreinador: number | null = null;
  if (filtra && habilitadas.has(CODIGO_TREINADOR)) {
    vagaDeTreinador = vagasDeTreinador(contexto?.vagasTreinador);
    if (vagaDeTreinador !== null) valores[CODIGO_TREINADOR] = vagaDeTreinador;
  }

  for (const funcao of compilarRegraVagas(regra)) {
    if (filtra && funcao.funcao === CODIGO_TREINADOR) continue;

    if ("digitado" in funcao) {
      valores[funcao.funcao] = undefined;
      anotar({ funcao: funcao.funcao, digitar: true });
      continue;
    }

    if ("fixo" in funcao) {
      const quantidade = descontarApoio(funcao, funcao.fixo, lidos);
      if (quantidade === null) {
        valores[funcao.funcao] = undefined;
        anotar({ funcao: funcao.funcao, variavel: "escalados" });
        continue;
      }
      valores[funcao.funcao] = quantidade;
      if (publica(funcao.funcao)) vagas.push({ funcao: funcao.funcao, quantidade });
      continue;
    }

    try {
      const bruto = avaliarFormula(funcao.expressao, valores);
      // Vaga é inteira e não negativa; fração sobe (meia pessoa é uma pessoa).
      const inteira = Math.max(0, Math.ceil(Math.round(bruto * 1e9) / 1e9));
      const quantidade = descontarApoio(funcao, inteira, lidos);
      if (quantidade === null) {
        valores[funcao.funcao] = undefined;
        anotar({ funcao: funcao.funcao, variavel: "escalados" });
        continue;
      }
      valores[funcao.funcao] = quantidade;
      if (publica(funcao.funcao)) vagas.push({ funcao: funcao.funcao, quantidade });
    } catch (cause: unknown) {
      if (!(cause instanceof VariavelAusenteError)) {
        throw cause;
      }
      valores[funcao.funcao] = undefined;
      anotar({ funcao: funcao.funcao, variavel: variavelHerdada(cause.variavel) });
    }
  }

  if (vagaDeTreinador !== null) vagas.push({ funcao: CODIGO_TREINADOR, quantidade: vagaDeTreinador });

  return { vagas, pendencias };
}

function lerEscalados(escalados: EscaladosNoEvento | undefined): EscaladosNoEvento | undefined {
  if (escalados === undefined) return undefined;
  const leitura = escaladosSchema.safeParse(escalados);
  if (!leitura.success) {
    throw new Error(`Contagem de escalados inválida: ${leitura.error.issues.map((issue) => issue.message).join("; ")}`);
  }
  return leitura.data;
}

/** Nulo = o chamador não mandou o mapa e Staff precisa dele. */
function descontarApoio(
  funcao: FuncaoCompilada,
  quantidade: number,
  escalados: EscaladosNoEvento | undefined,
): number | null {
  if (funcao.funcao !== "STAFF") return quantidade;
  if ("expressao" in funcao && citaEscalados(funcao.expressao)) return quantidade;
  if (!escalados) return null;
  return Math.max(0, quantidade - escalados.apoio);
}

export function totalDeVagas(resultado: ResultadoVagas): number {
  return resultado.vagas.reduce((soma, vaga) => soma + vaga.quantidade, 0);
}
