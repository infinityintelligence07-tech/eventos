import Link from "next/link";

import type { ItemDaAgenda } from "@/fluxos/inicio";

import { CARTAO, EXPLICACAO_DE_CARTAO, TITULO_DE_SECAO } from "../../_componentes/ui/classes";
import { dataCurta } from "../../_componentes/ui/formatos";

/**
 * "Liberam em breve" (doc 08 §4): trilhas que ainda não têm prazo correndo. Não são pendência: ficam fora da fila e
 * dos números, só para o time saber o que vem.
 */
export function LiberamEmBreve({ itens }: { itens: ItemDaAgenda[] }) {
  if (itens.length === 0) return null;
  return (
    <section aria-labelledby="liberam-em-breve" className={`${CARTAO} p-5`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id="liberam-em-breve" className={TITULO_DE_SECAO}>
          Liberam em breve
        </h2>
        <Link href="/dashboard/operacional?ver=liberacao" className="text-[13px] font-medium text-[var(--ds-tint-text)] hover:underline">
          Ver todas
        </Link>
      </div>
      <p className={EXPLICACAO_DE_CARTAO}>Sem prazo correndo. Não são pendência.</p>
      <ul className="mt-3 grid gap-2.5">
        {itens.map((item) => (
          <li key={`${item.href}-${item.detalhe}`} className="flex items-center gap-3">
            <span className="flex h-11 w-[52px] shrink-0 items-center justify-center rounded-[10px] bg-[var(--ds-surface-2)] text-[12.5px] font-semibold tabular-nums">{dataCurta(item.dia).slice(0, 5)}</span>
            <span className="min-w-0">
              <Link href={item.href} className="block truncate text-[13.5px] font-semibold text-[var(--ds-label)] hover:underline">
                {item.rotulo}
              </Link>
              <span className="block text-[12px] text-[var(--ds-label-2)]">{item.detalhe}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
