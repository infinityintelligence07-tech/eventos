import type { Metadata } from "next";
import type { ReactNode } from "react";

import { avisosParaATela } from "@/app/(time)/_servidor/avisos";
import { sair } from "@/app/(time)/_servidor/sessao";
import { logger } from "@/core/logging";
import { carregarSinoDaSdc } from "@/fluxos/sdc";

import { MolduraDaSdc } from "./_componentes/moldura-da-sdc";
import { exigirAtorSdc } from "./_servidor/ator-sdc";
import { abrirAvisoDaSdcAcao, marcarTodosComoLidosDaSdcAcao } from "./acoes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { default: "SDC", template: "%s · SDC · Eventos IAM" } };

/** Área da SDC (docs/09 §15), fora do (time): quem não é um ator SDC ativo não passa daqui e nada é lido antes. */
export default async function LayoutDaSdc({ children }: { children: ReactNode }) {
  const sdc = await exigirAtorSdc();
  const agora = new Date();
  // O sino é um lembrete: se a leitura falhar, a área abre sem ele.
  const sino = await carregarSinoDaSdc(sdc)
    .then((carregado) => ({ naoLidos: carregado.naoLidos, avisos: avisosParaATela(carregado.avisos, agora) }))
    .catch((erro: unknown) => {
      logger.error({ err: erro, componente: "sdc" }, "falha ao carregar os avisos do sino");
      return null;
    });
  return (
    <MolduraDaSdc nome={sdc.nome} email={sdc.email} sair={sair} avisos={sino && { sino, abrir: abrirAvisoDaSdcAcao, marcarTodos: marcarTodosComoLidosDaSdcAcao }}>
      {children}
    </MolduraDaSdc>
  );
}
