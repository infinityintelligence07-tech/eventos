// Que eventos a lista de Escalas mostra: os próximos 30, 60 ou 90 dias, ou um intervalo de datas escolhido na tela.
// Datas são dias de calendário (AAAA-MM-DD) em São Paulo. Com data válida, ela vale no lugar do período.

export const PERIODOS_DA_LISTA = [30, 60, 90] as const;
export type PeriodoDaLista = (typeof PERIODOS_DA_LISTA)[number];
export const PERIODO_PADRAO_DA_LISTA: PeriodoDaLista = 30;

/** O calendário dos campos vai de 2000 a 2100; fora disso a data é tratada como não preenchida. */
export const LIMITES_DAS_DATAS_DA_LISTA = { min: "2000-01-01", max: "2100-12-31" } as const;

export const ATE_ANTES_DE_DE = "A data \"Até\" está antes da data \"De\". Troque uma das duas.";

export type PedidoDaJanela = { periodo?: string | null; de?: string | null; ate?: string | null };

export type JanelaDaLista = {
  /** O que está valendo: as datas escolhidas ou o período de 30, 60 ou 90 dias. */
  origem: "datas" | "periodo";
  /** O período escolhido. Com `origem: "datas"` ele fica guardado, mas não filtra. */
  periodo: PeriodoDaLista;
  /** As datas válidas vindas do pedido (para os campos da tela). Nulo: não preenchida ou inválida. */
  datas: { de: string | null; ate: string | null };
  /** Intervalo aplicado, com os dois dias incluídos. Nulo: sem limite daquele lado. */
  de: string | null;
  ate: string | null;
  /** Mensagem para a tela quando as datas não puderam valer; a lista cai no período. */
  erro: string | null;
};

const UM_DIA_MS = 86_400_000;

function diaValido(texto: string | null | undefined): string | null {
  const dia = (texto ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) return null;
  const data = new Date(`${dia}T12:00:00Z`);
  // 31/02 não existe: o Date "corrige" para março e o texto deixa de bater.
  if (Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== dia) return null;
  if (dia < LIMITES_DAS_DATAS_DA_LISTA.min || dia > LIMITES_DAS_DATAS_DA_LISTA.max) return null;
  return dia;
}

function somarDias(dia: string, dias: number): string {
  return new Date(Date.parse(`${dia}T00:00:00Z`) + dias * UM_DIA_MS).toISOString().slice(0, 10);
}

/**
 * Lê `periodo`, `de` e `ate` da URL. `hoje` é o dia em São Paulo.
 * - Só "De": tudo a partir daquele dia. Só "Até": tudo até aquele dia. Os dois: o intervalo, com os dois dias.
 * - "Até" antes de "De": nada das datas vale, a lista fica no período e a tela mostra a mensagem.
 * - Data que não existe (ou fora de 2000–2100) conta como não preenchida.
 */
export function janelaDaLista(pedido: PedidoDaJanela, hoje: string): JanelaDaLista {
  const periodo = PERIODOS_DA_LISTA.find((dias) => String(dias) === pedido.periodo) ?? PERIODO_PADRAO_DA_LISTA;
  const datas = { de: diaValido(pedido.de), ate: diaValido(pedido.ate) };
  const noPeriodo = { origem: "periodo" as const, periodo, datas, de: hoje, ate: somarDias(hoje, periodo) };
  if (!datas.de && !datas.ate) return { ...noPeriodo, erro: null };
  if (datas.de && datas.ate && datas.ate < datas.de) return { ...noPeriodo, erro: ATE_ANTES_DE_DE };
  return { origem: "datas", periodo, datas, de: datas.de, ate: datas.ate, erro: null };
}
