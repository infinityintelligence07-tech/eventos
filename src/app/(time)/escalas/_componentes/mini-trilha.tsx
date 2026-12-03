import type { TrilhaNaLista } from "@/fluxos/escalas";

import { dataCurta } from "../../_componentes/ui/formatos";
import { textoDosDias } from "./trilha-visual";

// A trilha do evento em bolinhas, para a lista de Escalas (docs/08 §6.1): azul com check nas etapas concluídas, anel na
// que está aberta (laranja quando depende da agência ou de corrigir algo) e vazia nas que ainda não abriram. Sempre numa
// linha só, com ou sem gente de avião.

type Passo = TrilhaNaLista["passos"][number];

const AZUL = "var(--ds-brand)";
const CINZA = "var(--ds-separator)";

function Bolinha({ passo, x, y }: { passo: Passo; x: number; y: number }) {
  if (passo.estado === "FEITA") {
    return (
      <g>
        <circle cx={x} cy={y} r={5.5} fill={AZUL} />
        <path d={`M${x - 2.6} ${y + 0.2} l1.8 1.9 l3.4 -3.8`} fill="none" stroke="#fff" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
      </g>
    );
  }
  if (passo.estado === "ABERTA") {
    const cor = passo.destaque === "ATENCAO" ? "var(--ds-orange-deep)" : AZUL;
    return (
      <g>
        <circle cx={x} cy={y} r={5} fill="var(--ds-surface)" stroke={cor} strokeWidth={2} />
        <circle cx={x} cy={y} r={2.1} fill={cor} />
      </g>
    );
  }
  return <circle cx={x} cy={y} r={4.75} fill="var(--ds-surface)" stroke="var(--ds-label-3)" strokeWidth={1.5} />;
}

function Desenho({ trilha }: { trilha: TrilhaNaLista }) {
  const P = 20;
  const largura = P * (trilha.passos.length - 1) + 12;
  return (
    <svg width={largura} height={14} viewBox={`0 0 ${largura} 14`} aria-hidden>
      {trilha.passos.slice(0, -1).map((passo, indice) => (
        <line key={passo.chave} x1={6 + P * indice + 6} x2={6 + P * (indice + 1) - 6} y1={7} y2={7} stroke={passo.estado === "FEITA" ? AZUL : CINZA} strokeWidth={2} />
      ))}
      {trilha.passos.map((passo, indice) => (
        <Bolinha key={passo.chave} passo={passo} x={6 + P * indice} y={7} />
      ))}
    </svg>
  );
}

/** As bolinhas e, embaixo, "3 de 8 concluídas". O texto para leitor de tela diz a etapa de cada bolinha. */
export function MiniTrilha({ trilha }: { trilha: TrilhaNaLista }) {
  const lido = trilha.passos.map((passo) => `${passo.nome}: ${passo.estado === "FEITA" ? "concluída" : passo.estado === "ABERTA" ? "aberta" : "ainda não abriu"}`).join("; ");
  return (
    <span className="block">
      <Desenho trilha={trilha} />
      <span className="sr-only">{lido}.</span>
      <span className="mt-1 block text-[11.5px] text-[var(--ds-label-3)]">
        {trilha.feitas} de {trilha.total} concluídas
      </span>
    </span>
  );
}

/** "Escala" e, embaixo, o prazo e as outras etapas abertas. */
export function EtapaAtualNaLista({ trilha }: { trilha: TrilhaNaLista }) {
  if (trilha.concluido || !trilha.atual) return <span className="sem-caixa-alta font-semibold text-[var(--ds-green-deep)]">Concluído</span>;
  const { atual } = trilha;
  const atrasada = atual.prazo?.situacao === "ATRASADO";
  const segunda = [
    atual.prazo ? `${atrasada ? "era até" : "até"} ${dataCurta(atual.prazo.prazo)} · ${textoDosDias(atual.prazo.dias)}` : atual.legenda.toLowerCase(),
    trilha.emParalelo.length > 0 ? `também ${trilha.emParalelo.length === 1 ? "aberta" : "abertas"}: ${trilha.emParalelo.join(" e ")}` : null,
  ].filter(Boolean);
  return (
    <span className="block">
      <span className={`sem-caixa-alta block font-semibold ${atrasada ? "text-[var(--ds-red-deep)]" : ""}`}>{atual.nome}</span>
      <span className="block text-[12px] text-[var(--ds-label-2)]">{segunda.join(" · ")}</span>
    </span>
  );
}
