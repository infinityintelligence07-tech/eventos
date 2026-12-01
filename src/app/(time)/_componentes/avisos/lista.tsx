"use client";

import { Ban, BedDouble, CalendarClock, CircleAlert, CircleCheck, Clock, FilePlus, type LucideIcon, PartyPopper, Pencil, Plane, RotateCcw, Send, TriangleAlert, Undo2, X } from "lucide-react";

import type { TipoDeAviso } from "@/modules/avisos";

import { useAcao } from "../ui/acao";
import type { AcaoDeAviso, AvisoNaTela } from "./tipos";

// A lista de avisos do sino e da página (docs/08 §4.7). Cada aviso é um botão: abre o lugar de resolver e fica lido.

type Tom = "perigo" | "atencao" | "sucesso" | "informacao" | "neutro";

const VISUAL: Record<TipoDeAviso, { icone: LucideIcon; tom: Tom }> = {
  TRILHA_LIBERADA: { icone: FilePlus, tom: "informacao" },
  PRAZO_DE_ENVIO: { icone: Clock, tom: "atencao" },
  TRILHA_ENVIADA: { icone: Send, tom: "informacao" },
  PRAZO_DE_APROVACAO: { icone: Clock, tom: "atencao" },
  TRILHA_NAO_APROVADA: { icone: Undo2, tom: "atencao" },
  TRILHA_APROVADA: { icone: CircleCheck, tom: "sucesso" },
  PEDIDOS_LIBERADOS: { icone: Plane, tom: "informacao" },
  IMPEDIMENTO: { icone: CircleAlert, tom: "perigo" },
  EVENTO_CONCLUIDO: { icone: PartyPopper, tom: "sucesso" },
  TRILHA_REABERTA: { icone: RotateCcw, tom: "atencao" },
  PEDIDO_PARA_REVISAR: { icone: TriangleAlert, tom: "atencao" },
  DATA_DO_EVENTO_MUDOU: { icone: CalendarClock, tom: "atencao" },
  EVENTO_CANCELADO: { icone: Ban, tom: "perigo" },
  PEDIDO_ALTERADO: { icone: Pencil, tom: "atencao" },
  PEDIDO_CANCELADO: { icone: X, tom: "neutro" },
};

const AZULEJO: Record<Tom, string> = {
  perigo: "bg-[var(--ds-red-soft)] text-[var(--ds-red-deep)]",
  atencao: "bg-[var(--ds-orange-soft)] text-[var(--ds-orange-deep)]",
  sucesso: "bg-[var(--ds-green-soft)] text-[var(--ds-green-deep)]",
  informacao: "bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)]",
  neutro: "bg-[var(--ds-surface-2)] text-[var(--ds-label-2)]",
};

/** Prazo vencido e hotel pedem um ícone que diga mais do que o do tipo. */
function iconeDoAviso(aviso: AvisoNaTela): { Icone: LucideIcon; tom: Tom } {
  const { icone, tom } = VISUAL[aviso.tipo];
  if ((aviso.tipo === "PRAZO_DE_ENVIO" || aviso.tipo === "PRAZO_DE_APROVACAO") && aviso.titulo.includes("atrasad")) return { Icone: CircleAlert, tom: "perigo" };
  if (aviso.tipo === "PEDIDOS_LIBERADOS" && aviso.titulo.includes("hospedage")) return { Icone: BedDouble, tom };
  return { Icone: icone, tom };
}

const GRUPOS = ["Hoje", "Ontem", "Antes"] as const;

export function ListaDeAvisos({ avisos, abrir, vazio, comAcao = false }: { avisos: AvisoNaTela[]; abrir: AcaoDeAviso; vazio: string; comAcao?: boolean }) {
  const { despachar, pendente } = useAcao(abrir);
  if (avisos.length === 0) return <p className="px-5 py-10 text-center text-[14px] text-[var(--ds-label-2)]">{vazio}</p>;
  return (
    <form action={despachar} aria-busy={pendente}>
      {GRUPOS.map((grupo) => {
        const doGrupo = avisos.filter((aviso) => aviso.grupo === grupo);
        if (doGrupo.length === 0) return null;
        return (
          <section key={grupo} aria-label={grupo}>
            <h3 className="flex items-center gap-3 px-5 pt-4 pb-1.5 text-[11px] font-semibold tracking-[0.06em] text-[var(--ds-label-3)]">
              {grupo}
              <span aria-hidden className="h-px flex-1 bg-[var(--ds-separator)]" />
            </h3>
            <ul>
              {doGrupo.map((aviso) => {
                const { Icone, tom } = iconeDoAviso(aviso);
                return (
                  <li key={aviso.id}>
                    <button
                      type="submit"
                      name="avisoId"
                      value={aviso.id}
                      disabled={pendente}
                      className={`relative flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-[var(--ds-fill-4)] ${aviso.lido ? "" : "bg-[color-mix(in_srgb,var(--ds-brand)_5%,transparent)]"}`}
                    >
                      {!aviso.lido && <span aria-hidden className="absolute top-1/2 left-2 h-[7px] w-[7px] -translate-y-1/2 rounded-full bg-[var(--ds-brand)]" />}
                      <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${AZULEJO[tom]}`}>
                        <Icone size={18} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="sem-caixa-alta block text-[13.5px] font-semibold text-[var(--ds-label)]">
                          {aviso.lido ? null : <span className="sr-only">Não lido. </span>}
                          {aviso.titulo}
                        </span>
                        <span className="sem-caixa-alta mt-0.5 block text-[12.5px] font-normal text-[var(--ds-label-2)]">{aviso.detalhe}</span>
                      </span>
                      <span className="flex shrink-0 flex-col items-end gap-1">
                        <span className="text-[12px] font-normal tabular-nums text-[var(--ds-label-3)]">{aviso.quando}</span>
                        {comAcao && <span className="hidden text-[13px] font-semibold normal-case text-[var(--ds-tint-text)] sm:block">{aviso.acao} ›</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </form>
  );
}
