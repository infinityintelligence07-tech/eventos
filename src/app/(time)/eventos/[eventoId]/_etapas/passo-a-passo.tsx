"use client";

import { Check, Lock } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import type { ChaveDaEtapa, EtapaDoEvento } from "@/modules/escala";

import { etapaDaUrl, hrefDaEtapa, telaDoCaminho } from "./rotas";

// O passo a passo do evento, no lugar das abas (docs/08 §5.1): uma bolinha por etapa, o check nas concluídas, o
// cadeado nas que ainda não abriram. Sempre numa linha só: com gente de avião, a Escala de avião, a Aprovação do avião e
// Voos vêm depois da Aprovação (decisão de 03/12/2026).

type Passo = Pick<EtapaDoEvento, "chave" | "nome" | "numero" | "estado" | "legenda" | "destaque">;

const RAIO = 18;
const AZUL = "var(--ds-brand)";
const CINZA = "var(--ds-separator)";

function Bolinha({ passo, olhando }: { passo: Passo; olhando: boolean }) {
  const base = "relative z-[1] grid size-9 shrink-0 place-items-center rounded-full text-[14px] font-bold";
  if (passo.estado === "FEITA") {
    return (
      <span className={`${base} bg-[var(--ds-brand)] text-white ${olhando ? "ring-4 ring-[var(--ds-tint-soft)]" : ""}`}>
        <Check size={16} strokeWidth={3} aria-hidden />
      </span>
    );
  }
  if (passo.estado === "ABERTA") {
    const atencao = passo.destaque === "ATENCAO";
    return (
      <span className={`${base} text-white ring-4 ${atencao ? "bg-[var(--ds-orange-deep)] ring-[var(--ds-orange-soft)]" : "bg-[var(--ds-brand)] ring-[var(--ds-tint-soft)]"}`}>
        {passo.numero}
      </span>
    );
  }
  return (
    <span className={`${base} border border-[var(--ds-separator)] bg-[var(--ds-surface-2)] text-[var(--ds-label-3)] ${olhando ? "ring-4 ring-[var(--ds-separator)]" : ""}`}>
      <Lock size={14} aria-hidden />
    </span>
  );
}

function NoPasso({ eventoId, passo, olhando }: { eventoId: string; passo: Passo; olhando: boolean }) {
  const cor =
    passo.estado === "TRAVADA"
      ? olhando
        ? "text-[var(--ds-label-2)]"
        : "text-[var(--ds-label-3)]"
      : passo.estado === "ABERTA"
        ? passo.destaque === "ATENCAO"
          ? "text-[var(--ds-orange-deep)]"
          : "text-[var(--ds-tint-text)]"
        : "text-[var(--ds-label)]";
  const corDaLegenda =
    passo.estado === "FEITA"
      ? "text-[var(--ds-green-deep)]"
      : passo.estado === "ABERTA"
        ? passo.destaque === "ATENCAO"
          ? "text-[var(--ds-orange-deep)]"
          : "text-[var(--ds-tint-text)]"
        : "text-[var(--ds-label-3)]";
  const situacao = passo.estado === "FEITA" ? "concluída" : passo.estado === "ABERTA" ? "aberta" : "ainda não abriu";
  return (
    <Link
      href={hrefDaEtapa(eventoId, passo.chave)}
      aria-current={olhando ? "step" : undefined}
      aria-label={`Etapa ${passo.numero}, ${passo.nome}: ${situacao}. ${passo.legenda}`}
      className="group flex flex-col items-center gap-1 rounded-[10px] px-1 pb-1 text-center outline-offset-4"
    >
      <Bolinha passo={passo} olhando={olhando} />
      <span className={`sem-caixa-alta mt-1 text-[13px] leading-tight group-hover:underline ${olhando || passo.estado === "ABERTA" ? "font-semibold" : "font-medium"} ${cor}`}>{passo.nome}</span>
      <span className={`text-[11.5px] leading-tight ${corDaLegenda}`}>{passo.legenda}</span>
    </Link>
  );
}

/** O traço entre duas bolinhas vizinhas, em porcentagem da largura. */
function Traco({ x1, x2, feito }: { x1: number; x2: number; feito: boolean }) {
  return <span aria-hidden className="absolute h-[2px] rounded-full" style={{ background: feito ? AZUL : CINZA, left: `${x1}%`, top: 20 + RAIO - 1, width: `${x2 - x1}%` }} />;
}

export function PassoAPasso({ eventoId, etapas }: { eventoId: string; etapas: Passo[] }) {
  const caminho = usePathname();
  const busca = useSearchParams();
  const tela = telaDoCaminho(caminho);
  const olhando: ChaveDaEtapa | null = tela ? etapaDaUrl(tela, busca.get("etapa")) : null;
  const coluna = 100 / etapas.length;
  return (
    <nav aria-label="Trilha do evento" className="mb-6 overflow-x-auto rounded-[var(--ds-radius-lg)] bg-[var(--ds-surface)] shadow-[var(--ds-shadow-1)]">
      <ol className="relative grid px-4 py-5" style={{ gridTemplateColumns: `repeat(${etapas.length}, minmax(0, 1fr))`, minWidth: etapas.length * 112 }}>
        {etapas.slice(0, -1).map((etapa, indice) => (
          <Traco key={etapa.chave} x1={coluna * (indice + 0.5)} x2={coluna * (indice + 1.5)} feito={etapa.estado === "FEITA"} />
        ))}
        {etapas.map((etapa) => (
          <li key={etapa.chave} className="flex justify-center">
            <NoPasso eventoId={eventoId} passo={etapa} olhando={olhando === etapa.chave} />
          </li>
        ))}
      </ol>
    </nav>
  );
}
