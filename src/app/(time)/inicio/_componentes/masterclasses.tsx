import { ChevronRight } from "lucide-react";
import Link from "next/link";

import type { MasterclassesDoInicio } from "@/fluxos/inicio";

import { CARTAO, TITULO_DE_SECAO } from "../../_componentes/ui/classes";

const COR_DO_PERIODO = ["bg-[var(--ds-orange)]", "bg-[var(--ds-brand)]", "bg-[var(--ds-gray)]"];

/** Escalas de Masterclass a concluir nos próximos 30 dias: o total e quantas caem em cada semana (doc 08 §4). */
export function MasterclassesAConcluir({ masterclasses }: { masterclasses: MasterclassesDoInicio }) {
  const maior = Math.max(1, ...masterclasses.periodos.map((periodo) => periodo.quantidade));
  return (
    <section aria-labelledby="masterclasses-a-concluir" className={`${CARTAO} min-w-0 p-5`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="masterclasses-a-concluir" className={TITULO_DE_SECAO}>
          Masterclasses · 30 dias
        </h2>
        <Link href={masterclasses.href} className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--ds-tint-text)] hover:underline">
          Abrir lista
          <ChevronRight size={14} aria-hidden />
        </Link>
      </div>
      <p className="mt-3 flex items-baseline gap-2.5">
        <span className={`text-[28px] font-semibold leading-[1.2] tracking-[-0.02em] tabular-nums ${masterclasses.total === 0 ? "text-[var(--ds-label-3)]" : ""}`}>{masterclasses.total.toLocaleString("pt-BR")}</span>
        <span className="text-[13px] text-[var(--ds-label-2)]">{masterclasses.total === 1 ? "escala a concluir" : "escalas a concluir"}</span>
      </p>
      {masterclasses.total > 0 && (
        <dl className="mt-3 grid gap-3">
          {masterclasses.periodos.map((periodo, indice) => (
            <div key={periodo.rotulo} className="grid grid-cols-[96px_minmax(0,1fr)_28px] items-center gap-3">
              <dt className="text-[13px] text-[var(--ds-label)]">{periodo.rotulo}</dt>
              <dd className="contents">
                <span aria-hidden className="h-2.5 overflow-hidden rounded-full bg-[var(--ds-surface-2)]">
                  <span className={`block h-full rounded-full ${COR_DO_PERIODO[indice] ?? COR_DO_PERIODO[2]}`} style={{ width: `${Math.round((periodo.quantidade / maior) * 100)}%` }} />
                </span>
                <span className="text-right text-[13px] font-semibold tabular-nums">{periodo.quantidade}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
