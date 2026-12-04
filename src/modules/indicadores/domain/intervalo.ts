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
const FALTA_UM_LADO = "Informe a data de início e a data de fim.";
const INICIO_DEPOIS_DO_FIM = "A data de início precisa ser igual ou anterior à data de fim.";

const data = z.string().max(10, DATA_INVALIDA).regex(/^\d{4}-\d{2}-\d{2}$/, DATA_INVALIDA).refine(diaDeCalendario, DATA_INVALIDA);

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

export type LeituraDoIntervalo = { ok: true; origem: "ausente" } | { ok: true; origem: OrigemDoIntervalo; intervalo: IntervaloDeDatas } | { ok: false; motivo: string };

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

function dentroDoAlcance(inicio: string, fim: string, hoje: string): boolean {
  const limite = Number(hoje.slice(0, 4)) + 2;
  const ano = (dia: string) => Number(dia.slice(0, 4));
  return ano(inicio) >= PRIMEIRO_ANO && ano(fim) >= PRIMEIRO_ANO && ano(inicio) <= limite && ano(fim) <= limite;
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
    if (inicio.tipo === "invalido" || fim.tipo === "invalido" || inicio.tipo === "ausente" || fim.tipo === "ausente") {
      return { ok: false, motivo: inicio.tipo === "invalido" || fim.tipo === "invalido" ? DATA_INVALIDA : FALTA_UM_LADO };
    }
    const lido = intervaloExplicitoSchema.safeParse({ inicio: inicio.texto, fim: fim.texto });
    if (!lido.success) return { ok: false, motivo: lido.error.issues[0]?.message ?? DATA_INVALIDA };
    if (!dentroDoAlcance(lido.data.inicio, lido.data.fim, hoje)) return { ok: false, motivo: mensagemDoAlcance(hoje) };
    return { ok: true, origem: "intervalo", intervalo: montarIntervalo(lido.data.inicio, lido.data.fim) };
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
