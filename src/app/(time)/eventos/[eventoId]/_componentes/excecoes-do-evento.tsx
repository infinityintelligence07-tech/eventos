import { CalendarClock } from "lucide-react";

import type { ExcecoesDoEvento } from "@/fluxos/escalas";

import { CARTAO, TITULO_DE_CARTAO } from "../../../_componentes/ui/classes";
import { dataCurta, dataEHora, periodo } from "../../../_componentes/ui/formatos";
import { Chip } from "../../../_componentes/ui/situacao";
import { ChipDaEtapaFeita, ChipDoPrazo, IconeDaTrilha, NOME_DA_TRILHA } from "../../../escalas/_componentes/trilha-visual";
import { PedidosParaRevisar } from "../../../logistica/_componentes/pedidos-para-revisar";

// Exceções no Resumo do evento (docs/08 §5): a data mudou no IAM Control (o que era, o que ficou, os prazos antes e
// depois) e os pedidos que ficaram para revisar. As aprovações da líder continuam valendo.

export function ExcecoesNoResumo({ excecoes, podeManter, className = "" }: { excecoes: ExcecoesDoEvento; podeManter: boolean; className?: string }) {
  const { dataAlterada, paraRevisar } = excecoes;
  if (!dataAlterada && paraRevisar.length === 0) return null;
  return (
    <div className={className}>
      {dataAlterada && (
        <section aria-labelledby="data-alterada" className={`${CARTAO} mb-4 overflow-hidden`}>
          <div className="flex items-start gap-3 bg-[var(--ds-orange-soft)] px-5 py-3.5">
            <CalendarClock size={20} aria-hidden className="mt-0.5 shrink-0 text-[var(--ds-orange-deep)]" />
            <div>
              <h2 id="data-alterada" className="text-[14px] font-bold text-[var(--ds-orange-deep)]">
                A data deste evento mudou em {dataEHora(dataAlterada.em)}
              </h2>
              <p className="sem-caixa-alta text-[13.5px]">
                Era {periodo(dataAlterada.de.inicio, dataAlterada.de.fim)}. Agora é {periodo(dataAlterada.para.inicio, dataAlterada.para.fim)} (veio do IAM Control). As aprovações da líder continuam valendo; os prazos das etapas que
                faltam foram recalculados.
              </p>
            </div>
          </div>
          {dataAlterada.prazos.length > 0 && (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse text-[14px]">
                <caption className="px-5 pt-3 pb-1 text-left">
                  <span className={TITULO_DE_CARTAO}>Prazos das escalas</span>{" "}
                  <span className="text-[12.5px] font-normal text-[var(--ds-label-2)]">Contados do novo começo do evento. O que já foi feito não é recalculado.</span>
                </caption>
                <thead>
                  <tr className="text-left text-[12px] font-medium text-[var(--ds-label-2)]">
                    <th scope="col" className="px-5 py-2 font-medium">Escala</th>
                    <th scope="col" className="px-3 py-2 font-medium">Etapa</th>
                    <th scope="col" className="px-3 py-2 font-medium">O prazo era</th>
                    <th scope="col" className="px-3 py-2 font-medium">Prazo novo</th>
                    <th scope="col" className="px-3 py-2 font-medium">Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {dataAlterada.prazos.map((prazo) => (
                    <tr key={`${prazo.tipo}-${prazo.etapa}`} className="border-t border-[var(--ds-separator)]">
                      <td className="px-5 py-2.5">
                        <span className="flex items-center gap-2 font-medium">
                          <IconeDaTrilha tipo={prazo.tipo} size={16} /> {NOME_DA_TRILHA[prazo.tipo]}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">{prazo.etapa === "ENVIO" ? "Envio" : "Aprovação"}</td>
                      <td className={`px-3 py-2.5 tabular-nums ${prazo.novo && prazo.novo !== prazo.era ? "text-[var(--ds-label-3)] line-through" : ""}`}>{dataCurta(prazo.era)}</td>
                      <td className="px-3 py-2.5 font-medium tabular-nums">{prazo.novo ? dataCurta(prazo.novo) : <span className="font-normal text-[var(--ds-label-3)]">—</span>}</td>
                      <td className="px-3 py-2.5">
                        {prazo.feita ? (
                          <span className="flex flex-wrap items-center gap-1.5 text-[13px] text-[var(--ds-label-2)]">
                            Feita em {dataCurta(prazo.feita.dia)} <ChipDaEtapaFeita noPrazo={prazo.feita.noPrazo} diasDeAtraso={prazo.feita.diasDeAtraso} />
                          </span>
                        ) : prazo.pendencia ? (
                          <ChipDoPrazo dias={prazo.pendencia.dias} situacao={prazo.pendencia.situacao} />
                        ) : (
                          <Chip tom="neutro">Ainda não é a vez</Chip>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      <PedidosParaRevisar pedidos={paraRevisar} comEvento={false} podeManter={podeManter} />
    </div>
  );
}
