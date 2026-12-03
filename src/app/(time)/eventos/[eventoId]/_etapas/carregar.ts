import { cache } from "react";

import { carregarEtapasDoEvento } from "@/fluxos/escalas";

/** A trilha do evento, uma vez por requisição: o layout (o passo a passo) e a página (a etapa) leem a mesma. */
export const etapasNaTela = cache((eventoId: string) => carregarEtapasDoEvento(eventoId, new Date()));
