import { primeiroDiaDoMes, somarDias } from "./datas";

// Período da Dashboard (doc 08 §4.1): um mês ou um ano inteiro, sempre pelo dia em que o evento começa.
// `ate` é exclusivo (o primeiro dia depois do período), para a consulta usar `>= de and < ate`.
// O intervalo livre (início e fim na URL) fica em ./intervalo.ts. Esta função não lê `inicio`/`fim`:
// a aba Geral continua só com mês/ano. `lerIntervalo` só lê `periodo`/`ref` com `mesAno: true`.
// A dashboard da agência chama com `mesAno: false`.

export const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"] as const;
export const MESES_CURTOS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"] as const;

const PRIMEIRO_ANO = 2020;

export type TipoDoPeriodo = "mes" | "ano";

export type Periodo = {
  tipo: TipoDoPeriodo;
  /** "AAAA-MM" no mês; "AAAA" no ano. É o que vai na URL. */
  referencia: string;
  ano: number;
  /** 1 a 12; nulo no período de ano. */
  mes: number | null;
  de: string;
  ate: string;
  /** "Novembro de 2026" ou "2026". */
  rotulo: string;
  /** Como o período aparece numa comparação: "out" ou "2025". */
  rotuloCurto: string;
};

const maiuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

export function periodoDoMes(ano: number, mes: number): Periodo {
  const de = primeiroDiaDoMes(ano, mes);
  const anoReal = Number(de.slice(0, 4));
  const mesReal = Number(de.slice(5, 7));
  return {
    tipo: "mes",
    referencia: de.slice(0, 7),
    ano: anoReal,
    mes: mesReal,
    de,
    ate: primeiroDiaDoMes(anoReal, mesReal + 1),
    rotulo: `${maiuscula(MESES[mesReal - 1]!)} de ${anoReal}`,
    rotuloCurto: MESES_CURTOS[mesReal - 1]!,
  };
}

export function periodoDoAno(ano: number): Periodo {
  return { tipo: "ano", referencia: String(ano), ano, mes: null, de: `${ano}-01-01`, ate: `${ano + 1}-01-01`, rotulo: String(ano), rotuloCurto: String(ano) };
}

/**
 * Lê `periodo` (mes | ano) e `ref` (AAAA-MM | AAAA) da URL. Sem referência, ou com uma inválida, vale o mês (ou o
 * ano) de hoje. A troca de mês para ano mantém o ano da referência; de ano para mês cai em janeiro, ou no mês de
 * hoje quando o ano é o atual.
 */
export function lerPeriodo(pedido: { periodo?: string | null; ref?: string | null }, hoje: string): Periodo {
  const anoDeHoje = Number(hoje.slice(0, 4));
  const mesDeHoje = Number(hoje.slice(5, 7));
  const tipo: TipoDoPeriodo = pedido.periodo === "ano" ? "ano" : "mes";
  const ref = (pedido.ref ?? "").trim();
  const partes = /^(\d{4})(?:-(\d{2}))?$/.exec(ref);
  const ano = partes ? Number(partes[1]) : anoDeHoje;
  const mes = partes?.[2] ? Number(partes[2]) : null;
  const anoValido = ano >= PRIMEIRO_ANO && ano <= anoDeHoje + 2 ? ano : anoDeHoje;

  if (tipo === "ano") return periodoDoAno(anoValido);
  if (mes !== null && mes >= 1 && mes <= 12 && anoValido === ano) return periodoDoMes(anoValido, mes);
  return periodoDoMes(anoValido, anoValido === anoDeHoje ? mesDeHoje : 1);
}

export function periodoAnterior(periodo: Periodo): Periodo {
  return periodo.tipo === "ano" ? periodoDoAno(periodo.ano - 1) : periodoDoMes(periodo.ano, periodo.mes! - 1);
}

export function periodoSeguinte(periodo: Periodo): Periodo {
  return periodo.tipo === "ano" ? periodoDoAno(periodo.ano + 1) : periodoDoMes(periodo.ano, periodo.mes! + 1);
}

/** O dia está dentro do período? */
export function noPeriodo(dia: string, periodo: { de: string; ate: string }): boolean {
  return dia >= periodo.de && dia < periodo.ate;
}

// ───── Período da Dashboard do staff: uma janela que termina hoje.

export const PERIODOS_DO_STAFF = ["12-meses", "este-ano", "tudo"] as const;
export type ChaveDoPeriodoDoStaff = (typeof PERIODOS_DO_STAFF)[number];

export type PeriodoDoStaff = {
  chave: ChaveDoPeriodoDoStaff;
  /** Nulo = desde o começo. */
  de: string | null;
  /** Exclusivo: amanhã. Evento que ainda não começou não conta como "serviu". */
  ate: string;
  rotulo: string;
};

export function rotuloDoPeriodoDoStaff(chave: ChaveDoPeriodoDoStaff, hoje: string): string {
  switch (chave) {
    case "12-meses":
      return "Últimos 12 meses";
    case "este-ano":
      return `Em ${hoje.slice(0, 4)}`;
    case "tudo":
      return "Desde o começo";
    default: {
      const desconhecida: never = chave;
      throw new Error(`período desconhecido: ${String(desconhecida)}`);
    }
  }
}

export function lerPeriodoDoStaff(pedido: string | null | undefined, hoje: string): PeriodoDoStaff {
  const chave = PERIODOS_DO_STAFF.find((opcao) => opcao === pedido) ?? "12-meses";
  const ate = somarDias(hoje, 1);
  const ano = Number(hoje.slice(0, 4));
  const de = chave === "tudo" ? null : chave === "este-ano" ? `${ano}-01-01` : `${ano - 1}-${hoje.slice(5)}`;
  // 29/02 de um ano bissexto menos um ano não existe: cai em 28/02.
  const deValido = de !== null && chave === "12-meses" && hoje.slice(5) === "02-29" ? `${ano - 1}-02-28` : de;
  return { chave, de: deValido, ate, rotulo: rotuloDoPeriodoDoStaff(chave, hoje) };
}
