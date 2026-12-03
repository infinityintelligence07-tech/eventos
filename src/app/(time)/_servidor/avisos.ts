import type { Aviso } from "@/modules/avisos";

import type { AvisoNaTela } from "../_componentes/avisos/tipos";

// O aviso como a tela mostra: quando saiu ("06:00", "Ontem", "28/11"), em qual grupo entra e o nome da ação.

const FUSO = "America/Sao_Paulo";
const dia = (instante: Date) => instante.toLocaleDateString("en-CA", { timeZone: FUSO });
const UM_DIA_MS = 24 * 60 * 60 * 1000;

function acaoDoAviso(aviso: Aviso): string {
  if (aviso.href.startsWith("/escalas/aprovacao")) return "Abrir aprovação";
  if (aviso.href.includes("/escala")) return aviso.tipo === "TRILHA_NAO_APROVADA" ? "Rever escala" : "Abrir escala";
  if (aviso.href.startsWith("/logistica") || aviso.href.startsWith("/sdc")) return aviso.tipo === "PEDIDOS_LIBERADOS" || aviso.tipo === "EVENTO_CANCELADO" ? "Ver pedidos" : "Abrir pedido";
  return "Ver evento";
}

export function avisosParaATela(avisos: readonly Aviso[], agora: Date): AvisoNaTela[] {
  const hoje = dia(agora);
  const ontem = dia(new Date(agora.getTime() - UM_DIA_MS));
  return avisos.map((aviso) => {
    const quando = dia(aviso.criadoEm);
    const data = `${quando.slice(8, 10)}/${quando.slice(5, 7)}`;
    return {
      id: aviso.id,
      tipo: aviso.tipo,
      titulo: aviso.titulo,
      detalhe: aviso.detalhe,
      lido: aviso.lido,
      acao: acaoDoAviso(aviso),
      grupo: quando === hoje ? "Hoje" : quando === ontem ? "Ontem" : "Antes",
      quando: quando === hoje ? aviso.criadoEm.toLocaleTimeString("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" }) : quando === ontem ? "Ontem" : data,
    };
  });
}
