"use client";

import { useAcao } from "@/app/(time)/_componentes/ui";

import { definirAvisoAcao } from "../acoes";

/** Liga e desliga um tipo de aviso. É um botão com papel de interruptor: o leitor de tela diz "ligado" ou "desligado". */
export function InterruptorDoAviso({ tipo, nome, ligado, motivoDesabilitado }: { tipo: string; nome: string; ligado: boolean; motivoDesabilitado?: string }) {
  const { despachar, pendente } = useAcao(definirAvisoAcao);
  return (
    <form action={despachar}>
      <input type="hidden" name="tipo" value={tipo} />
      <input type="hidden" name="ligado" value={ligado ? "false" : "true"} />
      <button
        type="submit"
        role="switch"
        aria-checked={ligado}
        aria-label={`Aviso: ${nome}`}
        disabled={pendente || motivoDesabilitado !== undefined}
        title={motivoDesabilitado}
        className={`relative h-[22px] w-10 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${ligado ? "bg-[var(--ds-brand)]" : "bg-[var(--ds-gray-3)]"}`}
      >
        <span aria-hidden className={`absolute top-[2px] h-[18px] w-[18px] rounded-full bg-white shadow transition-[left] ${ligado ? "left-5" : "left-[2px]"}`} />
      </button>
    </form>
  );
}
