"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { useAtividade } from "@/app/(time)/_componentes/ui";

import { pedirReleitura } from "./pedir-releitura";

/** Relê os dados no servidor. Um link para a própria URL não faz isso no App Router. */
export function RecarregarPagina() {
  const router = useRouter();
  const [lendo, iniciar] = useTransition();
  useAtividade("carregando", lendo);

  return (
    <button
      type="button"
      onClick={() => pedirReleitura(router, iniciar)}
      aria-busy={lendo}
      className="font-medium text-[var(--ds-tint-text)] hover:underline"
    >
      Recarregar
    </button>
  );
}
