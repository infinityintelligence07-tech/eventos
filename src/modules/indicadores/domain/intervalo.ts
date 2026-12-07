import { z } from "zod";

import { diaDeCalendario, somarDias } from "./datas";
import { lerPeriodo } from "./periodo";

// Intervalo livre (início e fim, inclusivos) para a Dashboard da agência e, depois, Custos e Voos.
// O mês/ano da aba Geral continua em `lerPeriodo` e não lê `inicio`/`fim`.
// Datas explícitas, mesmo inválidas, não caem no mês/ano. Sem as duas datas, o padrão é "ausente"
// (na agência, eventos que ainda não terminaram). `mesAno: true` é que lê `periodo`/`ref`; a agência passa false.

/** Fuso civil das datas do seletor. A consulta converte o instante do evento para este fuso antes de comparar o dia. */
export const FUSO_DO_INTERVALO = "America/Sao_Paulo" as const;

const PRIMEIRO_ANO = 2020;
const DATA_INVALIDA = "Data inválida.";
/** Dia que não existe no calendário (31/02) ou que não está no formato AAAA-MM-DD. */
export const MENSAGEM_DATA_INEXISTENTE = "Esta data não existe. Use o formato do calendário.";
const FALTA_UM_LADO = "Informe a data de início e a data de fim.";
const INICIO_DEPOIS_DO_FIM = "A data de início precisa ser igual ou anterior à data de fim.";

const data = z.string().max(10, DATA_INVALIDA).regex(/^\d{4}-\d{2}-\d{2}$/, MENSAGEM_DATA_INEXISTENTE).refine(diaDeCalendario, MENSAGEM_DATA_INEXISTENTE);

/** As duas datas da URL, antes do fuso, do alcance e da precedência com o mês/ano. */
export const intervaloExplicitoSchema = z.object({ inicio: data, fim: data }).refine((valor) => valor.inicio <= valor.fim, INICIO_DEPOIS_DO_FIM);

export type IntervaloDeDatas = {
  /** Inclusivo. */
  inicio: string;
  /** Inclusivo. */
  fim: string;
  /** Igual a `inicio`. Consulta: `>= de`. */
  de: string;
  /** O dia seguinte a `fim`. Consulta: `< ate`. */
  ate: string;
  fuso: typeof FUSO_DO_INTERVALO;
  /** "01/11/2026 a 30/11/2026", ou um dia só. */
  rotulo: string;
};

export type OrigemDoIntervalo = "intervalo" | "mes-ano";

export type CampoDoErroDoIntervalo = "inicio" | "fim" | "ambos";

export type LeituraDoIntervalo = { ok: true; origem: "ausente" } | { ok: true; origem: OrigemDoIntervalo; intervalo: IntervaloDeDatas } | { ok: false; motivo: string; campo: CampoDoErroDoIntervalo };

/** O seletor e o servidor usam a mesma janela: 01/01/2020 até 31/12 do ano de hoje + 2. */
export function limitesDoIntervalo(hoje: string): { min: string; max: string } {
  if (!diaDeCalendario(hoje)) throw new Error("hoje precisa ser uma data AAAA-MM-DD.");
  return { min: `${PRIMEIRO_ANO}-01-01`, max: `${Number(hoje.slice(0, 4)) + 2}-12-31` };
}

export type OpcoesDaLeituraDoIntervalo = {
  /**
   * Sem início e fim, lê `periodo`/`ref` como `lerPeriodo`. A agência passa `false`: mês/ano na URL não filtra.
   * Custos e Voos podem passar `true`.
   */
  mesAno: boolean;
};

type CampoLido = { tipo: "ausente" } | { tipo: "texto"; texto: string } | { tipo: "invalido" };

function lerCampo(valor: unknown): CampoLido {
  if (valor == null) return { tipo: "ausente" };
  if (typeof valor !== "string") return { tipo: "invalido" };
  const texto = valor.trim();
  if (!texto) return { tipo: "ausente" };
  if (texto.length > 10) return { tipo: "invalido" };
  return { tipo: "texto", texto };
}

function textoCurto(valor: unknown, maximo: number): string | null {
  if (typeof valor !== "string") return null;
  const texto = valor.trim();
  if (!texto || texto.length > maximo) return null;
  return texto;
}

function dataCurta(dia: string): string {
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
}

function montarIntervalo(inicio: string, fim: string): IntervaloDeDatas {
  return {
    inicio,
    fim,
    de: inicio,
    ate: somarDias(fim, 1),
    fuso: FUSO_DO_INTERVALO,
    rotulo: inicio === fim ? dataCurta(inicio) : `${dataCurta(inicio)} a ${dataCurta(fim)}`,
  };
}

function mensagemDoAlcance(hoje: string): string {
  return `Use datas entre ${PRIMEIRO_ANO} e ${Number(hoje.slice(0, 4)) + 2}.`;
}

function foraDoAlcance(dia: string, hoje: string): boolean {
  const ano = Number(dia.slice(0, 4));
  return ano < PRIMEIRO_ANO || ano > Number(hoje.slice(0, 4)) + 2;
}

function campoDos(inicioRuim: boolean, fimRuim: boolean): CampoDoErroDoIntervalo {
  if (inicioRuim && fimRuim) return "ambos";
  return inicioRuim ? "inicio" : "fim";
}

/**
 * Lê `inicio` e `fim` (AAAA-MM-DD, inclusivos). Com `mesAno: true` e sem as duas datas, lê `periodo`/`ref`.
 * Não lê o relógio: `hoje` chega pronto, no fuso de São Paulo. O padrão de `mesAno` é false.
 */
export function lerIntervalo(
  pedido: { inicio?: unknown; fim?: unknown; periodo?: unknown; ref?: unknown },
  hoje: string,
  opcoes: OpcoesDaLeituraDoIntervalo = { mesAno: false },
): LeituraDoIntervalo {
  if (!diaDeCalendario(hoje)) throw new Error("hoje precisa ser uma data AAAA-MM-DD.");

  const inicio = lerCampo(pedido.inicio);
  const fim = lerCampo(pedido.fim);
  if (inicio.tipo !== "ausente" || fim.tipo !== "ausente") {
    if (inicio.tipo === "invalido" || fim.tipo === "invalido") {
      return { ok: false, motivo: DATA_INVALIDA, campo: campoDos(inicio.tipo === "invalido", fim.tipo === "invalido") };
    }
    const inicioInexistente = inicio.tipo === "texto" && !diaDeCalendario(inicio.texto);
    const fimInexistente = fim.tipo === "texto" && !diaDeCalendario(fim.texto);
    if (inicioInexistente || fimInexistente) {
      return { ok: false, motivo: MENSAGEM_DATA_INEXISTENTE, campo: campoDos(inicioInexistente, fimInexistente) };
    }
    if (inicio.tipo === "ausente" || fim.tipo === "ausente") {
      return { ok: false, motivo: FALTA_UM_LADO, campo: campoDos(inicio.tipo === "ausente", fim.tipo === "ausente") };
    }
    const lido = intervaloExplicitoSchema.safeParse({ inicio: inicio.texto, fim: fim.texto });
    if (!lido.success) return { ok: false, motivo: lido.error.issues[0]?.message ?? INICIO_DEPOIS_DO_FIM, campo: "fim" };
    if (foraDoAlcance(inicio.texto, hoje) || foraDoAlcance(fim.texto, hoje)) {
      return { ok: false, motivo: mensagemDoAlcance(hoje), campo: campoDos(foraDoAlcance(inicio.texto, hoje), foraDoAlcance(fim.texto, hoje)) };
    }
    return { ok: true, origem: "intervalo", intervalo: montarIntervalo(inicio.texto, fim.texto) };
  }

  if (!opcoes.mesAno) return { ok: true, origem: "ausente" };

  const periodo = textoCurto(pedido.periodo, 3);
  const ref = textoCurto(pedido.ref, 7);
  const periodoConhecido = periodo === "mes" || periodo === "ano" ? periodo : null;
  const refConhecida = ref !== null && /^\d{4}(?:-\d{2})?$/.test(ref) ? ref : null;
  if (!periodoConhecido && !refConhecida) return { ok: true, origem: "ausente" };

  const mesAno = lerPeriodo({ periodo: periodoConhecido, ref: refConhecida }, hoje);
  return { ok: true, origem: "mes-ano", intervalo: montarIntervalo(mesAno.de, somarDias(mesAno.ate, -1)) };
}
