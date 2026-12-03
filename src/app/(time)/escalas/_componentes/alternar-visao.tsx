"use client";

import { LayoutGrid, List } from "lucide-react";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";

import { useAtividade } from "@/app/(time)/_componentes/ui";

import { COOKIE_DA_VISAO, type Visao } from "./visao";

const OPCOES = [
  { valor: "blocos", rotulo: "Blocos", Icone: LayoutGrid },
  { valor: "lista", rotulo: "Lista", Icone: List },
] as const;

const UM_ANO_EM_SEGUNDOS = 365 * 24 * 60 * 60;

/**
 * Troca entre ver os eventos em blocos ou em lista. Os filtros da URL não mudam: só a forma de mostrar.
 * A escolha vai para um cookie de preferência (um ano, só em /escalas) e a página é lida de novo no servidor.
 */
export function AlternarVisao({ visao }: { visao: Visao }) {
  const router = useRouter();
  // O botão marca na hora; os eventos na outra forma chegam logo depois.
  const [escolhida, setEscolhida] = useOptimistic(visao);
  const [trocando, trocar] = useTransition();
  useAtividade("carregando", trocando);

  function escolher(nova: Visao) {
    if (nova === escolhida) return;
    document.cookie = `${COOKIE_DA_VISAO}=${nova}; path=/escalas; max-age=${UM_ANO_EM_SEGUNDOS}; samesite=lax`;
    trocar(() => {
      setEscolhida(nova);
      router.refresh();
    });
  }

  return (
    <div
      role="group"
      aria-label="Visualização dos eventos"
      aria-busy={trocando}
      className="inline-flex gap-0.5 rounded-[10px] border border-[var(--ds-separator)] bg-[var(--ds-surface)] p-0.5"
    >
      {OPCOES.map(({ valor, rotulo, Icone }) => {
        const ativa = valor === escolhida;
        return (
          <button
            key={valor}
            type="button"
            aria-pressed={ativa}
            onClick={() => escolher(valor)}
            className={`inline-flex h-[34px] items-center gap-1.5 rounded-[8px] px-3 text-[13px] font-medium ${
              ativa ? "bg-[var(--ds-brand)] text-white" : "text-[var(--ds-label)] hover:bg-[var(--ds-fill-4)]"
            }`}
          >
            <Icone size={16} aria-hidden />
            {rotulo}
          </button>
        );
      })}
    </div>
  );
}
