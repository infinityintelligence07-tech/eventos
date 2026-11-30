import { Check } from "lucide-react";
import type { ReactNode } from "react";

import type { TrilhaDoEvento } from "@/fluxos/escalas";

import { CARTAO } from "../../../../_componentes/ui/classes";
import { dataCurta, dataEHora } from "../../../../_componentes/ui/formatos";
import { Chip } from "../../../../_componentes/ui/situacao";
import { ChipDaEtapaFeita, ChipDoEstado, ChipDoPrazo, IconeDaTrilha, NOME_DA_TRILHA, QUEM_E_DA_TRILHA, textoDosDias } from "../../../../escalas/_componentes/trilha-visual";

// "Prazos desta escala" (docs/08 §6.2): um cartão por trilha, com o estado e os três marcos em linha do tempo
// (liberação, envio, aprovação). Estado e prazo são coisas separadas: a cor do prazo nunca troca o estado.

type EstadoDoPasso = "feito" | "atual" | "atencao" | "atraso" | "futuro";

type Passo = { estado: EstadoDoPasso; rotulo: string; valor: string; selo?: ReactNode };

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

function estadoDoPrazo(situacao: "NO_PRAZO" | "ATENCAO" | "ATRASADO"): EstadoDoPasso {
  if (situacao === "ATRASADO") return "atraso";
  return situacao === "ATENCAO" ? "atencao" : "atual";
}

function passosDaTrilha(trilha: TrilhaDoEvento, hoje: string): Passo[] {
  const { marcos, pendencia } = trilha;
  const liberada = hoje >= marcos.liberacao;
  const liberacao: Passo = liberada
    ? { estado: "feito", rotulo: "Liberada", valor: dataCurta(marcos.liberacao) }
    : { estado: "futuro", rotulo: "Libera em", valor: dataCurta(marcos.liberacao), selo: <Chip tom="neutro">{textoDosDias(diasEntre(hoje, marcos.liberacao))}</Chip> };

  let envio: Passo = { estado: "futuro", rotulo: "Enviar para aprovação até", valor: dataCurta(marcos.envio) };
  if (trilha.envio) envio = { estado: "feito", rotulo: "Enviada", valor: dataCurta(trilha.envio.dia), selo: <ChipDaEtapaFeita {...trilha.envio} /> };
  else if (trilha.status === "AGUARDANDO_APROVACAO" || trilha.status === "APROVADA") envio = { estado: "feito", rotulo: "Enviada", valor: "—" };
  else if (pendencia?.etapa === "ENVIO") envio = { ...envio, estado: estadoDoPrazo(pendencia.situacao), selo: <ChipDoPrazo dias={pendencia.dias} situacao={pendencia.situacao} /> };

  let aprovacao: Passo = { estado: "futuro", rotulo: "A líder aprova até", valor: dataCurta(marcos.aprovacao) };
  if (trilha.status === "APROVADA") {
    aprovacao = { estado: "feito", rotulo: "Aprovada pela líder", valor: trilha.aprovacao ? dataCurta(trilha.aprovacao.dia) : "—", selo: trilha.aprovacao ? <ChipDaEtapaFeita {...trilha.aprovacao} /> : undefined };
  } else if (pendencia?.etapa === "APROVACAO") {
    aprovacao = { ...aprovacao, estado: estadoDoPrazo(pendencia.situacao), selo: <ChipDoPrazo dias={pendencia.dias} situacao={pendencia.situacao} /> };
  }
  return [liberacao, envio, aprovacao];
}

const COR_DO_PASSO: Record<Exclude<EstadoDoPasso, "feito" | "futuro">, string> = {
  atual: "border-[var(--ds-tint)] [&>span]:bg-[var(--ds-tint)]",
  atencao: "border-[var(--ds-orange-deep)] [&>span]:bg-[var(--ds-orange-deep)]",
  atraso: "border-[var(--ds-red-deep)] [&>span]:bg-[var(--ds-red-deep)]",
};

function Marcador({ estado }: { estado: EstadoDoPasso }) {
  if (estado === "feito") {
    return (
      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--ds-tint)] text-white">
        <Check size={13} strokeWidth={3} aria-hidden />
      </span>
    );
  }
  if (estado === "futuro") return <span className="h-5 w-5 shrink-0 rounded-full border-2 border-[var(--ds-separator)] bg-[var(--ds-surface)]" />;
  return (
    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 bg-[var(--ds-surface)] ${COR_DO_PASSO[estado]}`}>
      <span className="h-2 w-2 rounded-full" />
    </span>
  );
}

function rodapeDaTrilha(trilha: TrilhaDoEvento, semClassificacao: number, semVoo: boolean): ReactNode {
  if (trilha.estado === "NAO_SE_APLICA") return semVoo ? "Este evento está marcado como sem voo." : "Evento do polo de casa: a equipe é de lá, ninguém vai de avião.";
  if (trilha.estado === "AGUARDANDO_LIBERACAO" && trilha.pessoas === 0) return "Sem prazo correndo até a liberação.";
  const pessoas = trilha.pessoas === 1 ? "1 pessoa" : `${trilha.pessoas} pessoas`;
  const classificar = trilha.tipo === "SEM_VOO" && semClassificacao > 0 ? ` · ${semClassificacao} sem deslocamento definido` : "";
  if (trilha.status === "DEVOLVIDA" && trilha.devolucao) {
    return (
      <>
        Não aprovada em {dataEHora(trilha.devolucao.em)}
        {trilha.devolucao.por ? ` por ${trilha.devolucao.por}` : ""}: <span className="sem-caixa-alta text-[var(--ds-label)]">“{trilha.devolucao.motivo ?? "sem motivo informado"}”</span>
      </>
    );
  }
  if (trilha.status === "APROVADA" && trilha.aprovadaPor) return `${pessoas}${classificar} · aprovada por ${trilha.aprovadaPor}`;
  if (trilha.status === "AGUARDANDO_APROVACAO" && trilha.enviadaPor) return `${pessoas}${classificar} · enviada por ${trilha.enviadaPor}`;
  return `${pessoas}${classificar}`;
}

function CartaoDaTrilha({ trilha, hoje, semClassificacao, semVoo }: { trilha: TrilhaDoEvento; hoje: string; semClassificacao: number; semVoo: boolean }) {
  const apagada = trilha.estado === "NAO_SE_APLICA" || trilha.estado === "AGUARDANDO_LIBERACAO";
  const passos = passosDaTrilha(trilha, hoje);
  const idDoTitulo = `prazo-${trilha.tipo}`;
  return (
    <article
      aria-labelledby={idDoTitulo}
      className={apagada ? "min-w-0 rounded-[var(--ds-radius-lg)] border border-dashed border-[var(--ds-separator)] bg-[var(--ds-surface-1)] p-5" : `${CARTAO} min-w-0 p-5`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${apagada ? "bg-[var(--ds-fill-4)] text-[var(--ds-label-2)]" : "bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)]"}`}>
            <IconeDaTrilha tipo={trilha.tipo} size={20} />
          </span>
          <div>
            <h3 id={idDoTitulo} className="text-[16px] font-bold">
              {NOME_DA_TRILHA[trilha.tipo]}
            </h3>
            <p className="text-[12.5px] text-[var(--ds-label-2)]">{QUEM_E_DA_TRILHA[trilha.tipo]}</p>
          </div>
        </div>
        <ChipDoEstado estado={trilha.estado} />
      </div>

      {trilha.estado !== "NAO_SE_APLICA" && (
        <ol className="mt-5 grid grid-cols-3 gap-2">
          {passos.map((passo, indice) => (
            <li key={passo.rotulo} className="min-w-0">
              <div className="flex items-center gap-2">
                <Marcador estado={passo.estado} />
                {indice < passos.length - 1 && (
                  <span aria-hidden className={`h-0.5 flex-1 ${passo.estado === "feito" ? "bg-[var(--ds-tint)]" : "border-t-2 border-dashed border-[var(--ds-separator)]"}`} />
                )}
              </div>
              <p className="mt-2 text-[12px] text-[var(--ds-label-2)]">{passo.rotulo}</p>
              <p className={`text-[14px] font-semibold tabular-nums ${passo.estado === "futuro" ? "text-[var(--ds-label-3)]" : ""}`}>{passo.valor}</p>
              {passo.selo && <p className="mt-1.5">{passo.selo}</p>}
            </li>
          ))}
        </ol>
      )}

      <p className="mt-4 border-t border-[var(--ds-separator)] pt-3 text-[13px] text-[var(--ds-label-2)]">{rodapeDaTrilha(trilha, semClassificacao, semVoo)}</p>
    </article>
  );
}

export function PrazosDasTrilhas({ trilhas, hoje, semClassificacao, semVoo }: { trilhas: TrilhaDoEvento[]; hoje: string; semClassificacao: number; semVoo: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {trilhas.map((trilha) => (
        <CartaoDaTrilha key={trilha.tipo} trilha={trilha} hoje={hoje} semClassificacao={semClassificacao} semVoo={semVoo} />
      ))}
    </div>
  );
}
