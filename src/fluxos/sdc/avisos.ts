import type { AtorSdcDaEscrita } from "@/fluxos/_base";
import { abrirAviso, carregarAvisos, carregarSinoDeAvisos, marcarAvisosComoLidos, type PaginaDeAvisos, type SinoDeAvisos } from "@/fluxos/avisos";

// O sino da agência (docs/08 §10.5). O leitor é sempre a pessoa da agência que entrou: ela só enxerga os avisos do
// público AGENCIA (pedidos liberados, alterados ou cancelados e evento cancelado), nunca os do time.

type Sdc = AtorSdcDaEscrita;

export function carregarSinoDaSdc(sdc: Sdc): Promise<SinoDeAvisos> {
  return carregarSinoDeAvisos({ acessoSdcId: sdc.acessoSdcId });
}

export function carregarAvisosDaSdc(sdc: Sdc, pedido: { ver?: string | null }): Promise<PaginaDeAvisos> {
  return carregarAvisos({ acessoSdcId: sdc.acessoSdcId }, pedido);
}

export function abrirAvisoDaSdc(avisoId: string, sdc: Sdc, agora: Date): Promise<string | null> {
  return abrirAviso({ acessoSdcId: sdc.acessoSdcId }, sdc, { avisoId, agora });
}

export function marcarAvisosDaSdcComoLidos(sdc: Sdc, agora: Date): Promise<number> {
  return marcarAvisosComoLidos({ acessoSdcId: sdc.acessoSdcId }, sdc, { agora });
}
