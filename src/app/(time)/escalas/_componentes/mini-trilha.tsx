import type { TrilhaNaLista } from "@/fluxos/escalas";

import { dataCurta } from "../../_componentes/ui/formatos";
import { textoDosDias } from "./trilha-visual";

// A trilha do evento em bolinhas, para a lista de Escalas (docs/08 §6.1): azul com check nas etapas concluídas, anel na
// que está aberta (laranja quando depende da agência ou de corrigir algo) e vazia nas que ainda não abriram. Evento com
// gente de avião mostra as duas frentes, a do avião em cima e a local embaixo.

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

const feita = (passo: Passo | undefined) => passo?.estado === "FEITA";
const aberta = (passo: Passo | undefined) => passo !== undefined && passo.estado !== "TRAVADA";

function Desenho({ trilha }: { trilha: TrilhaNaLista }) {
  const P = 20;
  if (!trilha.comAviao) {
    const largura = P * (trilha.passos.length - 1) + 12;
    return (
      <svg width={largura} height={14} viewBox={`0 0 ${largura} 14`} aria-hidden>
        {trilha.passos.slice(0, -1).map((passo, indice) => (
          <line key={passo.chave} x1={6 + P * indice + 6} x2={6 + P * (indice + 1) - 6} y1={7} y2={7} stroke={feita(passo) ? AZUL : CINZA} strokeWidth={2} />
        ))}
        {trilha.passos.map((passo, indice) => (
          <Bolinha key={passo.chave} passo={passo} x={6 + P * indice} y={7} />
        ))}
      </svg>
    );
  }
  const da = (frente: Passo["frente"]) => trilha.passos.filter((passo) => passo.frente === frente);
  const [inicio, aviao, local, fim] = [da("INICIO"), da("AVIAO"), da("LOCAL"), da("FIM")];
  const [cima, meio, baixo] = [7, 15, 23];
  const x0 = 6;
  const bifurca = x0 + P * 0.6;
  const xDaFrente = (indice: number) => x0 + P * (1.25 + indice);
  const junta = xDaFrente(Math.max(aviao.length, local.length) - 1) + P * 0.65;
  const xDoFim = (indice: number) => junta + P * (0.65 + indice);
  const largura = xDoFim(fim.length - 1) + 6;
  const duas = feita(aviao.at(-1)) && feita(local.at(-1));
  const traco = (x1: number, y1: number, x2: number, y2: number, azul: boolean, chave: string) => <line key={chave} x1={x1} y1={y1} x2={x2} y2={y2} stroke={azul ? AZUL : CINZA} strokeWidth={1.5} />;
  return (
    <svg width={largura} height={30} viewBox={`0 0 ${largura} 30`} aria-hidden>
      {traco(x0 + 6, meio, bifurca, meio, feita(inicio[0]), "inicio")}
      {traco(bifurca, cima, bifurca, meio, aberta(aviao[0]), "sobe")}
      {traco(bifurca, meio, bifurca, baixo, aberta(local[0]), "desce")}
      {traco(bifurca, cima, xDaFrente(0) - 6, cima, aberta(aviao[0]), "aviao")}
      {traco(bifurca, baixo, xDaFrente(0) - 6, baixo, aberta(local[0]), "local")}
      {aviao.slice(0, -1).map((passo, indice) => traco(xDaFrente(indice) + 6, cima, xDaFrente(indice + 1) - 6, cima, feita(passo), passo.chave))}
      {local.slice(0, -1).map((passo, indice) => traco(xDaFrente(indice) + 6, baixo, xDaFrente(indice + 1) - 6, baixo, feita(passo), passo.chave))}
      {traco(xDaFrente(aviao.length - 1) + 6, cima, junta, cima, feita(aviao.at(-1)), "fim-aviao")}
      {traco(xDaFrente(local.length - 1) + 6, baixo, junta, baixo, feita(local.at(-1)), "fim-local")}
      {traco(junta, cima, junta, baixo, duas, "junta")}
      {traco(junta, meio, xDoFim(0) - 6, meio, duas, "depois")}
      {fim.slice(0, -1).map((passo, indice) => traco(xDoFim(indice) + 6, meio, xDoFim(indice + 1) - 6, meio, feita(passo), passo.chave))}
      {inicio.map((passo) => (
        <Bolinha key={passo.chave} passo={passo} x={x0} y={meio} />
      ))}
      {aviao.map((passo, indice) => (
        <Bolinha key={passo.chave} passo={passo} x={xDaFrente(indice)} y={cima} />
      ))}
      {local.map((passo, indice) => (
        <Bolinha key={passo.chave} passo={passo} x={xDaFrente(indice)} y={baixo} />
      ))}
      {fim.map((passo, indice) => (
        <Bolinha key={passo.chave} passo={passo} x={xDoFim(indice)} y={meio} />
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

/** "Escala" e, embaixo, o prazo ou o que anda em paralelo. */
export function EtapaAtualNaLista({ trilha }: { trilha: TrilhaNaLista }) {
  if (trilha.concluido || !trilha.atual) return <span className="sem-caixa-alta font-semibold text-[var(--ds-green-deep)]">Concluído</span>;
  const { atual } = trilha;
  const atrasada = atual.prazo?.situacao === "ATRASADO";
  const segunda = [
    atual.prazo ? `${atrasada ? "era até" : "até"} ${dataCurta(atual.prazo.prazo)} · ${textoDosDias(atual.prazo.dias)}` : atual.legenda.toLowerCase(),
    trilha.emParalelo.length > 0 ? `${trilha.emParalelo.join(" e ")} em paralelo` : null,
  ].filter(Boolean);
  return (
    <span className="block">
      <span className={`sem-caixa-alta block font-semibold ${atrasada ? "text-[var(--ds-red-deep)]" : ""}`}>{atual.nome}</span>
      <span className="block text-[12px] text-[var(--ds-label-2)]">{segunda.join(" · ")}</span>
    </span>
  );
}
