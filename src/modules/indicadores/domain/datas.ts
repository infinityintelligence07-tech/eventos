// Datas de calendário (AAAA-MM-DD) no fuso America/Sao_Paulo. O instante "agora" chega como parâmetro.

const FUSO = "America/Sao_Paulo";
const UM_DIA_MS = 86_400_000;

/** `AAAA-MM-DD` que existe no calendário (29/02 só em ano bissexto). A conferência é em UTC, sem o fuso da máquina. */
export function diaDeCalendario(texto: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const data = new Date(`${texto}T12:00:00Z`);
  return !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === texto;
}

/** Dia (AAAA-MM-DD) do instante em São Paulo. */
export function dataEmSaoPaulo(instante: Date): string {
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instante);
  const parte = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((item) => item.type === tipo)?.value ?? "";
  return `${parte("year")}-${parte("month")}-${parte("day")}`;
}

function diaUtc(data: string): number {
  return Date.UTC(Number(data.slice(0, 4)), Number(data.slice(5, 7)) - 1, Number(data.slice(8, 10)));
}

/** Dias de `de` até `ate` (negativo se `ate` vem antes). */
export function diasEntre(de: string, ate: string): number {
  return Math.round((diaUtc(ate) - diaUtc(de)) / UM_DIA_MS);
}

export function somarDias(data: string, dias: number): string {
  return new Date(diaUtc(data) + dias * UM_DIA_MS).toISOString().slice(0, 10);
}

const doisDigitos = (numero: number) => String(numero).padStart(2, "0");

/** Primeiro dia do mês (`mes` de 1 a 12; aceita 0 e 13 para virar o ano). */
export function primeiroDiaDoMes(ano: number, mes: number): string {
  const virada = Math.floor((mes - 1) / 12);
  const noAno = ((((mes - 1) % 12) + 12) % 12) + 1;
  return `${ano + virada}-${doisDigitos(noAno)}-01`;
}
