import { ChevronRight, CircleCheck, Hourglass, type LucideIcon, MessageCircle, Plane, Send } from "lucide-react";
import Link from "next/link";

import type { NumeroDoInicio, TomDoNumero } from "@/fluxos/inicio";

import { CARTAO, CARTAO_CLICAVEL, LINK_QUE_COBRE } from "../../_componentes/ui/classes";

const ICONE: Record<NumeroDoInicio["chave"], LucideIcon> = { enviar: Send, aprovacao: Hourglass, copys: MessageCircle, agencia: Plane };

/** Quadrado do ícone, ponto e texto do contexto, por tom. Zero ("sucesso") fica neutro: só o contexto é verde. */
const VISUAL: Record<TomDoNumero, { azulejo: string; ponto: string; contexto: string }> = {
  sucesso: { azulejo: "bg-[var(--ds-surface-2)] text-[var(--ds-label-2)]", ponto: "", contexto: "text-[var(--ds-green-deep)]" },
  neutro: { azulejo: "bg-[var(--ds-surface-2)] text-[var(--ds-label-2)]", ponto: "bg-[var(--ds-gray)]", contexto: "text-[var(--ds-label-2)]" },
  atencao: { azulejo: "bg-[var(--ds-orange-soft)] text-[var(--ds-orange-deep)]", ponto: "bg-[var(--ds-orange)]", contexto: "text-[var(--ds-orange-deep)]" },
  perigo: { azulejo: "bg-[var(--ds-red-soft)] text-[var(--ds-red-deep)]", ponto: "bg-[var(--ds-red)]", contexto: "text-[var(--ds-red-deep)]" },
};

/** Os quatro números do topo (doc 08 §4): o valor, e embaixo o que ele quer dizer hoje. O cartão inteiro é o atalho. */
export function NumerosDoTopo({ numeros }: { numeros: NumeroDoInicio[] }) {
  return (
    <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {numeros.map((numero) => {
        const Icone = ICONE[numero.chave];
        const visual = VISUAL[numero.tom];
        return (
          <div key={numero.chave} className={`${CARTAO} ${CARTAO_CLICAVEL} px-5 pt-5 pb-3`}>
            <div className="flex items-start gap-3.5">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${visual.azulejo}`}>
                <Icone size={20} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-[var(--ds-label-2)]">
                  <Link href={numero.href} className={`hover:text-[var(--ds-label)] ${LINK_QUE_COBRE}`}>
                    {numero.rotulo}
                  </Link>
                </p>
                {numero.valor === null ? (
                  <p className="mt-1 text-[14px] text-[var(--ds-red-deep)]">Não foi possível carregar.</p>
                ) : (
                  <p className={`text-[28px] font-semibold leading-[1.2] tracking-[-0.02em] tabular-nums ${numero.valor === 0 ? "text-[var(--ds-label-3)]" : ""}`}>
                    {numero.valor.toLocaleString("pt-BR")}
                  </p>
                )}
              </div>
              <ChevronRight size={16} aria-hidden className="mt-1 shrink-0 text-[var(--ds-label-3)]" />
            </div>
            {numero.contexto && (
              <p className={`mt-3 flex items-center gap-2 border-t border-[var(--ds-separator)] pt-2.5 text-[12px] font-medium ${visual.contexto}`}>
                {numero.tom === "sucesso" ? <CircleCheck size={14} aria-hidden className="shrink-0" /> : <span aria-hidden className={`h-[7px] w-[7px] shrink-0 rounded-full ${visual.ponto}`} />}
                <span className="min-w-0">{numero.contexto}</span>
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
