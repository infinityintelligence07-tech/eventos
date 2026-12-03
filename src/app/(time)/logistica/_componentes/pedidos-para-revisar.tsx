import { TriangleAlert } from "lucide-react";
import Link from "next/link";

import { CARTAO, Chip, formatar } from "@/app/(time)/_componentes/ui";
import type { PedidoParaRevisar } from "@/fluxos/logistica";
import { explicacaoDaRevisao, rotuloDaRevisao } from "@/modules/logistica";

import { ManterPedido } from "./manter-pedido";

// Pedidos marcados "Revisar" (docs/08 §10.6): algo mudou depois do pedido e nada foi cancelado sozinho. Aparece no topo
// de Voos e de Hospedagem e no Resumo do evento. O time decide em cada um: alterar, cancelar ou manter.

const enderecoDoPedido = (pedido: PedidoParaRevisar) =>
  pedido.tipo === "VOO" ? `/logistica/voos?evento=${pedido.evento.id}&ref=${pedido.referencia}` : `/logistica/hospedagem?evento=${pedido.evento.id}`;

function situacao(pedido: PedidoParaRevisar) {
  if (pedido.situacao === "EMITIDO") return <Chip tom="sucesso">{pedido.tipo === "VOO" ? "Comprado" : "Reservada"}</Chip>;
  if (pedido.situacao === "ALTERADO") return <Chip tom="atencao">Alterado, esperando a agência</Chip>;
  return <Chip tom="neutro">{pedido.tipo === "VOO" ? "A comprar" : "A reservar"}</Chip>;
}

export function PedidosParaRevisar({ pedidos, comEvento = true, podeManter }: { pedidos: PedidoParaRevisar[]; comEvento?: boolean; /** Quem vê pode gerir a logística e a escrita está ligada. */ podeManter: boolean }) {
  if (pedidos.length === 0) return null;
  const quantos = pedidos.length === 1 ? "1 pedido para revisar" : `${pedidos.length} pedidos para revisar`;
  return (
    <section aria-labelledby="pedidos-para-revisar" className={`${CARTAO} mb-4 overflow-hidden`}>
      <div className="flex items-start gap-3 bg-[var(--ds-orange-soft)] px-5 py-3">
        <TriangleAlert size={18} aria-hidden className="mt-0.5 shrink-0 text-[var(--ds-orange-deep)]" />
        <div>
          <h2 id="pedidos-para-revisar" className="text-[14px] font-bold text-[var(--ds-orange-deep)]">
            {quantos}
          </h2>
          <p className="sem-caixa-alta text-[13px]">Algo mudou depois do pedido. Nada foi cancelado sozinho. Decida em cada um: alterar, cancelar ou manter.</p>
        </div>
      </div>
      <ul className="divide-y divide-[var(--ds-separator)]">
        {pedidos.map((pedido) => {
          const comprado = pedido.situacao === "EMITIDO";
          return (
            <li key={pedido.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-5 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-[14px] font-semibold">
                    {pedido.referencia} · {pedido.tipo === "VOO" ? (pedido.pessoaNome ?? "Voo") : "Hospedagem"}
                  </span>
                  {situacao(pedido)}
                  {comprado && pedido.valorCentavos !== null && <span className="text-[12.5px] tabular-nums text-[var(--ds-label-2)]">{formatar.dinheiro(pedido.valorCentavos)} pagos</span>}
                </p>
                {comEvento && <p className="mt-0.5 text-[12.5px] text-[var(--ds-label-2)]">{pedido.evento.codigo ?? pedido.evento.nome}</p>}
                <p className="sem-caixa-alta mt-1.5 text-[13px]">
                  <span className="font-semibold text-[var(--ds-orange-deep)]">Revisar · {rotuloDaRevisao(pedido.motivo)}.</span> {pedido.detalhe ? `${pedido.detalhe} ` : ""}
                  {explicacaoDaRevisao(pedido.motivo, comprado)}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Link href={enderecoDoPedido(pedido)} className="text-[13px] font-semibold text-[var(--ds-tint-text)] hover:underline">
                  {pedido.tipo === "VOO" ? "Abrir pedido para alterar ou cancelar ›" : "Abrir na Hospedagem ›"}
                </Link>
                {podeManter && <ManterPedido pedidoId={pedido.id} referencia={pedido.referencia} />}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
