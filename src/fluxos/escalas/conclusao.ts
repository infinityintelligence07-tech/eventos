import { bancoParaLeitura } from "@/fluxos/_base";
import { criarRepositorioTrilhas, type TipoDaTrilha, trilhaContaNoEvento } from "@/modules/escala";
import { criarRepositorioVoosPrevistos, type LogisticaDoEvento, logisticaConcluida } from "@/modules/logistica";

// "Escala e logística concluídas" (docs/07 §4.11): todas as trilhas que contam aprovadas, todo mundo de avião com o
// voo emitido e, se alguém precisa de hotel, a reserva registrada pela agência. Não quer dizer que o evento aconteceu.

export type ConclusaoDoEvento = {
  eventoId: string;
  concluido: boolean;
  /** As trilhas que ainda não foram aprovadas (Masterclass: `["SEM_VOO"]` enquanto a escala não foi concluída). */
  escala: { aprovada: boolean; faltam: TipoDaTrilha[] };
  voos: LogisticaDoEvento["voos"] & { ok: boolean };
  hotel: LogisticaDoEvento["hotel"] & { ok: boolean };
};

/** Nulo = evento não encontrado. Evento cancelado nunca está concluído. */
export async function carregarConclusaoDoEvento(eventoId: string): Promise<ConclusaoDoEvento | null> {
  const db = await bancoParaLeitura();
  const trilhas = criarRepositorioTrilhas(db);
  const evento = await trilhas.evento(eventoId);
  if (!evento) return null;

  const [estados, pessoas, deAviao] = await Promise.all([trilhas.estados(eventoId), trilhas.pessoasPorTrilha(eventoId), trilhas.pessoasDeAviao(eventoId)]);
  // Masterclass não tem trilha: vale a escala inteira, concluída por quem monta.
  const faltam = evento.masterclass
    ? evento.escalaAprovada
      ? []
      : (["SEM_VOO"] as TipoDaTrilha[])
    : estados.filter((trilha) => trilhaContaNoEvento(trilha.tipo, trilha.status, pessoas[trilha.tipo]) && trilha.status !== "APROVADA").map((trilha) => trilha.tipo);
  const logistica = await criarRepositorioVoosPrevistos(db).logisticaDoEvento(eventoId, deAviao);
  const feita = logisticaConcluida(logistica);
  const aprovada = faltam.length === 0;
  return {
    eventoId,
    concluido: evento.status !== "CANCELADO" && aprovada && feita.concluida,
    escala: { aprovada, faltam },
    voos: { ...logistica.voos, ok: feita.voos },
    hotel: { ...logistica.hotel, ok: feita.hotel },
  };
}
