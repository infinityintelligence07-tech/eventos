import { cache } from "react";

import { carregarResumos, montarInicio, pendenciasPorArea, type ResumoDaOrigem } from "@/fluxos/inicio";
import { dataEmSaoPaulo } from "@/modules/eventos";

import type { ContadoresDoMenu } from "../_componentes/menu";

/** Os resumos de cada aba, uma vez por requisição: o menu lateral e o Painel de controle usam os mesmos. */
export const resumosDaRequisicao = cache((): Promise<ResumoDaOrigem[]> => carregarResumos(new Date()));

/**
 * Pendências de cada item do menu (as mesmas da fila do Painel de controle). O layout só é refeito na carga da página e depois
 * de uma ação que grava, então o número pode ficar para trás enquanto se navega: é um lembrete, não a conta oficial.
 */
export async function contadoresDoMenu(): Promise<ContadoresDoMenu> {
  const { fila } = montarInicio(await resumosDaRequisicao(), dataEmSaoPaulo(new Date()));
  const porArea = pendenciasPorArea(fila);
  return { Escalas: porArea.escalas, Disponibilidade: porArea.disponibilidade, Comunicação: porArea.copys, Voos: porArea.voos, Custos: porArea.custos };
}
