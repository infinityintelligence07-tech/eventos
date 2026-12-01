import type { Metadata } from "next";

import { ListaDeAvisos } from "@/app/(time)/_componentes/avisos/lista";
import { CARTAO, TITULO_DA_PAGINA } from "@/app/(time)/_componentes/ui/classes";
import { avisosParaATela } from "@/app/(time)/_servidor/avisos";
import { carregarAvisosDaSdc } from "@/fluxos/sdc";

import { exigirAtorSdc } from "../_servidor/ator-sdc";
import { abrirAvisoDaSdcAcao } from "../acoes";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Avisos" };

/** Os avisos da agência (docs/08 §10.5): pedidos liberados, alterados ou cancelados pelo time e evento cancelado. */
export default async function PaginaDeAvisosDaSdc() {
  const sdc = await exigirAtorSdc();
  const pagina = await carregarAvisosDaSdc(sdc, {});
  return (
    <>
      <h1 className={TITULO_DA_PAGINA}>Avisos</h1>
      <p className="mt-1 mb-5 text-[14px] text-[var(--ds-label-2)]">
        {pagina.naoLidos === 0 ? "Nenhum não lido" : pagina.naoLidos === 1 ? "1 não lido" : `${pagina.naoLidos} não lidos`} · avisos dos pedidos do time de eventos para a agência
      </p>
      <section aria-label="Avisos" className={`${CARTAO} overflow-hidden pb-2`}>
        <ListaDeAvisos avisos={avisosParaATela(pagina.avisos, new Date())} abrir={abrirAvisoDaSdcAcao} comAcao vazio="Nenhum aviso por enquanto. Eles aparecem aqui quando o time libera, altera ou cancela um pedido." />
      </section>
    </>
  );
}
