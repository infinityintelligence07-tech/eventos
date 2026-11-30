import { CalendarCheck, ChevronRight, ListChecks, type LucideIcon, Receipt } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CARTAO, LINK_QUE_COBRE, TITULO_DE_SECAO } from "../../_componentes/ui/classes";
import { CopiarLinkDoCadastro } from "./copiar-link-do-cadastro";

const LINHA = "relative flex items-center gap-3 py-3 hover:bg-[var(--ds-fill-4)]";
const AZULEJO = "flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)]";
const ROTULO = "min-w-0 flex-1 text-left text-[14px] font-medium text-[var(--ds-label)]";

function Atalho({ icone: Icone, href, children }: { icone: LucideIcon; href: string; children: ReactNode }) {
  return (
    <li className={`${LINHA} border-t border-[var(--ds-separator)] first:border-t-0`}>
      <span aria-hidden className={AZULEJO}>
        <Icone size={18} />
      </span>
      <Link href={href} className={`${ROTULO} ${LINK_QUE_COBRE}`}>
        {children}
      </Link>
      <ChevronRight size={16} aria-hidden className="shrink-0 text-[var(--ds-label-3)]" />
    </li>
  );
}

/** O que o time mais começa do zero, a um clique (doc 08 §4). `linkDoCadastro` nulo: o site não tem endereço público. */
export function Atalhos({ linkDoCadastro }: { linkDoCadastro: string | null }) {
  return (
    <section aria-labelledby="atalhos" className={`${CARTAO} min-w-0 px-5 pt-5 pb-2`}>
      <h2 id="atalhos" className={TITULO_DE_SECAO}>
        Atalhos
      </h2>
      <ul className="mt-2">
        <Atalho icone={CalendarCheck} href="/disponibilidade/nova">
          Nova enquete de disponibilidade
        </Atalho>
        <Atalho icone={Receipt} href="/custos/nova">
          Nova solicitação de custo
        </Atalho>
        <Atalho icone={ListChecks} href="/escalas/aprovacao">
          Fila de aprovação de escalas
        </Atalho>
        {linkDoCadastro && (
          <li className={`${LINHA} border-t border-[var(--ds-separator)]`}>
            <CopiarLinkDoCadastro link={linkDoCadastro} classeDoAzulejo={AZULEJO} classeDoRotulo={`${ROTULO} ${LINK_QUE_COBRE}`} />
          </li>
        )}
      </ul>
    </section>
  );
}
