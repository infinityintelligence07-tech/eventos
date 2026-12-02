"use client";

import { Check, Lock } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

import type { ChaveDaEtapa, EtapaDoEvento } from "@/modules/escala";

import { etapaDaUrl, hrefDaEtapa, telaDoCaminho } from "./rotas";

// O passo a passo do evento, no lugar das abas (docs/08 §5.1): uma bolinha por etapa, o check nas concluídas, o
// cadeado nas que ainda não abriram. Com gente de avião, a frente do avião e a local aparecem lado a lado.

type Passo = Pick<EtapaDoEvento, "chave" | "nome" | "numero" | "estado" | "legenda" | "destaque" | "frente">;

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

/** Um traço entre dois pontos da grade, em porcentagem da largura e pixels da altura. */
function Traco({ x1, x2, y1, y2, feito }: { x1: number; x2: number; y1: number; y2: number; feito: boolean }) {
  const horizontal = y1 === y2;
  return (
    <span
      aria-hidden
      className="absolute rounded-full"
      style={{
        background: feito ? AZUL : CINZA,
        left: `${Math.min(x1, x2)}%`,
        top: Math.min(y1, y2) - (horizontal ? 1 : 0),
        width: horizontal ? `${Math.abs(x2 - x1)}%` : 2,
        height: horizontal ? 2 : Math.abs(y2 - y1) + 2,
        marginLeft: horizontal ? 0 : -1,
      }}
    />
  );
}

export function PassoAPasso({ eventoId, etapas, comAviao }: { eventoId: string; etapas: Passo[]; comAviao: boolean }) {
  const caminho = usePathname();
  const busca = useSearchParams();
  const tela = telaDoCaminho(caminho);
  const olhando: ChaveDaEtapa | null = tela ? etapaDaUrl(tela, busca.get("etapa")) : null;
  const feita = (chave: ChaveDaEtapa) => etapas.find((etapa) => etapa.chave === chave)?.estado === "FEITA";
  const aberta = (chave: ChaveDaEtapa) => etapas.find((etapa) => etapa.chave === chave)?.estado !== "TRAVADA";

  if (!comAviao) {
    const coluna = 100 / etapas.length;
    return (
      <nav aria-label="Trilha do evento" className="mb-6 overflow-x-auto rounded-[var(--ds-radius-lg)] bg-[var(--ds-surface)] shadow-[var(--ds-shadow-1)]">
        <ol className="relative grid min-w-[560px] px-4 py-5" style={{ gridTemplateColumns: `repeat(${etapas.length}, minmax(0, 1fr))` }}>
          {etapas.slice(0, -1).map((etapa, indice) => (
            <Traco key={etapa.chave} x1={coluna * (indice + 0.5)} x2={coluna * (indice + 1.5)} y1={20 + RAIO} y2={20 + RAIO} feito={etapa.estado === "FEITA"} />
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

  // Com avião: Vagas, as duas frentes (avião em cima, local embaixo) e o que vem depois das duas.
  const daFrente = (frente: Passo["frente"]) => etapas.filter((etapa) => etapa.frente === frente);
  const [inicio, aviao, local, fim] = [daFrente("INICIO"), daFrente("AVIAO"), daFrente("LOCAL"), daFrente("FIM")];
  const colunas = 1 + Math.max(aviao.length, local.length) + fim.length;
  const largura = 100 / colunas;
  const centro = (coluna: number) => largura * (coluna + 0.5);
  const [cima, baixo] = [20 + RAIO, 20 + RAIO + 104];
  const meio = (cima + baixo) / 2;
  const bifurca = largura;
  const junta = largura * (1 + Math.max(aviao.length, local.length));
  const duasFeitas = feita("APROVACAO_AVIAO") && feita("APROVACAO");

  return (
    <nav aria-label="Trilha do evento" className="mb-6 overflow-x-auto rounded-[var(--ds-radius-lg)] bg-[var(--ds-surface)] shadow-[var(--ds-shadow-1)]">
      <div className="relative min-w-[860px] px-4" style={{ height: baixo + 84 }}>
        <div className="absolute inset-x-4 inset-y-0">
          <Traco x1={centro(0)} x2={bifurca} y1={meio} y2={meio} feito={feita("VAGAS")} />
          <Traco x1={bifurca} x2={bifurca} y1={cima} y2={meio} feito={aberta("ESCALA_AVIAO")} />
          <Traco x1={bifurca} x2={bifurca} y1={meio} y2={baixo} feito={aberta("ESCALA")} />
          <Traco x1={bifurca} x2={centro(1)} y1={cima} y2={cima} feito={aberta("ESCALA_AVIAO")} />
          <Traco x1={bifurca} x2={centro(1)} y1={baixo} y2={baixo} feito={aberta("ESCALA")} />
          {aviao.slice(0, -1).map((etapa, indice) => (
            <Traco key={etapa.chave} x1={centro(1 + indice)} x2={centro(2 + indice)} y1={cima} y2={cima} feito={etapa.estado === "FEITA"} />
          ))}
          {local.slice(0, -1).map((etapa, indice) => (
            <Traco key={etapa.chave} x1={centro(1 + indice)} x2={centro(2 + indice)} y1={baixo} y2={baixo} feito={etapa.estado === "FEITA"} />
          ))}
          <Traco x1={centro(aviao.length)} x2={junta} y1={cima} y2={cima} feito={aviao.at(-1)?.estado === "FEITA"} />
          <Traco x1={centro(local.length)} x2={junta} y1={baixo} y2={baixo} feito={local.at(-1)?.estado === "FEITA"} />
          <Traco x1={junta} x2={junta} y1={cima} y2={baixo} feito={duasFeitas} />
          <Traco x1={junta} x2={centro(colunas - fim.length)} y1={meio} y2={meio} feito={duasFeitas} />
          {fim.slice(0, -1).map((etapa, indice) => (
            <Traco key={etapa.chave} x1={centro(colunas - fim.length + indice)} x2={centro(colunas - fim.length + indice + 1)} y1={meio} y2={meio} feito={etapa.estado === "FEITA"} />
          ))}
          <span aria-hidden className="absolute text-[10px] font-semibold tracking-wide text-[var(--ds-label-3)]" style={{ left: `calc(${bifurca}% + 8px)`, top: cima - 20 }}>
            Avião
          </span>
          <span aria-hidden className="absolute text-[10px] font-semibold tracking-wide text-[var(--ds-label-3)]" style={{ left: `calc(${bifurca}% + 8px)`, top: baixo + 6 }}>
            Local
          </span>
          <ol className="contents">
            {[
              ...inicio.map((etapa, indice) => ({ etapa, coluna: indice, topo: meio })),
              ...aviao.map((etapa, indice) => ({ etapa, coluna: 1 + indice, topo: cima })),
              ...local.map((etapa, indice) => ({ etapa, coluna: 1 + indice, topo: baixo })),
              ...fim.map((etapa, indice) => ({ etapa, coluna: colunas - fim.length + indice, topo: meio })),
            ].map(({ etapa, coluna, topo }) => (
              <li key={etapa.chave} className="absolute flex -translate-x-1/2 justify-center" style={{ left: `${centro(coluna)}%`, top: topo - RAIO, width: `${largura}%` }}>
                <NoPasso eventoId={eventoId} passo={etapa} olhando={olhando === etapa.chave} />
              </li>
            ))}
          </ol>
        </div>
      </div>
    </nav>
  );
}
