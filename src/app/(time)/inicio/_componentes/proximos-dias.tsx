import { ChevronRight, Presentation } from "lucide-react";
import Link from "next/link";

import type { EventoDaSemana } from "@/fluxos/inicio";
import type { SituacaoNoCalendario } from "@/modules/eventos";

import { Aviso } from "../../_componentes/ui/aviso";
import { BotaoLink } from "../../_componentes/ui/botao-link";
import { CARTAO, LINK_QUE_COBRE, TITULO_DE_SECAO } from "../../_componentes/ui/classes";
import { EstadoVazio } from "../../_componentes/ui/estados";
import { dataCurta, periodo } from "../../_componentes/ui/formatos";
import { ChipDaEscala } from "../../_componentes/ui/situacao";
import { BarraDeVagas, textoDasVagas } from "./barra-de-vagas";

const DIAS = 7;
const DIA_DA_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

/** Cor da faixa do evento na semana e da barra de vagas: a mesma leitura dos chips de situação. */
const COR_DA_SITUACAO: Record<SituacaoNoCalendario, string> = {
  SEM_ESCALA: "bg-[var(--ds-gray-2)]",
  RASCUNHO: "bg-[var(--ds-orange)]",
  AGUARDANDO_APROVACAO: "bg-[var(--ds-teal)]",
  DEVOLVIDA: "bg-[var(--ds-red)]",
  APROVADA: "bg-[var(--ds-brand)]",
  COMUNICADA: "bg-[var(--ds-green)]",
  CONCLUIDO: "bg-[var(--ds-green)]",
  CANCELADO: "bg-[var(--ds-gray-3)]",
};

/** Datas sem hora (AAAA-MM-DD): a conta é em UTC para o dia não mudar com o fuso. */
function somarDias(dia: string, quantos: number): string {
  const data = new Date(`${dia}T00:00:00Z`);
  data.setUTCDate(data.getUTCDate() + quantos);
  return data.toISOString().slice(0, 10);
}

function quandoAcontece(evento: EventoDaSemana, hoje: string): string {
  if (evento.dataFim === hoje) return evento.dataInicio === hoje ? "Só hoje" : "Termina hoje";
  if (evento.dataInicio === hoje) return `Começa hoje · até ${dataCurta(evento.dataFim)}`;
  if (evento.dataInicio < hoje) return `Em andamento · até ${dataCurta(evento.dataFim)}`;
  return periodo(evento.dataInicio, evento.dataFim);
}

/** Os 7 dias a partir de hoje, com uma faixa por evento nos dias em que ele acontece. */
function Semana({ hoje, eventos }: { hoje: string; eventos: EventoDaSemana[] }) {
  const dias = Array.from({ length: DIAS }, (_, indice) => somarDias(hoje, indice));
  const ultimo = dias[DIAS - 1]!;
  return (
    <div aria-hidden className="mt-4">
      <div className="grid grid-cols-7 text-center">
        {dias.map((dia, indice) => (
          <div key={dia}>
            <p className={`text-[10px] font-semibold tracking-[0.05em] ${indice === 0 ? "text-[var(--ds-tint-text)]" : "text-[var(--ds-label-2)]"}`}>{DIA_DA_SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()]}</p>
            <p className={`mx-auto mt-1 flex h-[30px] w-[30px] items-center justify-center rounded-full text-[14px] font-semibold tabular-nums ${indice === 0 ? "bg-[var(--ds-brand)] text-white" : ""}`}>
              {dia.slice(8, 10)}
            </p>
          </div>
        ))}
      </div>
      <div className="mt-2 grid grid-flow-row-dense grid-cols-7 gap-y-1">
        {eventos.map((evento) => {
          const de = evento.dataInicio < hoje ? hoje : evento.dataInicio;
          const ate = evento.dataFim > ultimo ? ultimo : evento.dataFim;
          const coluna = dias.indexOf(de);
          const vao = dias.indexOf(ate) - coluna + 1;
          if (coluna < 0 || vao < 1) return null;
          return <span key={evento.id} className={`mx-1 h-[5px] rounded-full ${COR_DA_SITUACAO[evento.situacao]}`} style={{ gridColumn: `${coluna + 1} / span ${vao}` }} />;
        })}
      </div>
    </div>
  );
}

function Evento({ evento, hoje }: { evento: EventoDaSemana; hoje: string }) {
  const primeiroDia = evento.dataInicio < hoje ? hoje : evento.dataInicio;
  return (
    <li className="relative flex gap-3.5 border-t border-[var(--ds-separator)] py-4 hover:bg-[var(--ds-fill-4)]">
      <span aria-hidden className="flex h-[52px] w-[46px] shrink-0 flex-col items-center justify-center rounded-[10px] bg-[var(--ds-surface-2)]">
        <span className="text-[10px] font-semibold tracking-[0.05em] text-[var(--ds-label-2)]">{MES[Number(primeiroDia.slice(5, 7)) - 1]}</span>
        <span className="text-[18px] font-bold leading-[1.15] tabular-nums">{primeiroDia.slice(8, 10)}</span>
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <Link href={`/eventos/${evento.id}`} className={`text-[14px] font-semibold text-[var(--ds-label)] ${LINK_QUE_COBRE}`}>
            {evento.codigo ?? evento.nome}
          </Link>
          <ChipDaEscala situacao={evento.situacao} />
        </div>
        <p className="mt-0.5 text-[12px] text-[var(--ds-label-2)]">{[quandoAcontece(evento, hoje), evento.local?.cidade ?? evento.poloCodigo].filter(Boolean).join(" · ")}</p>
        <div className="mt-2 flex items-center gap-3">
          <BarraDeVagas preenchidas={evento.preenchidas} total={evento.vagas} cor={COR_DA_SITUACAO[evento.situacao]} className="flex-1" />
          <span className="shrink-0 text-[12px] font-medium tabular-nums text-[var(--ds-label-2)]">{textoDasVagas(evento.preenchidas, evento.vagas)}</span>
        </div>
      </div>
    </li>
  );
}

/** "Próximos 7 dias" (doc 08 §4): a semana em faixas e, embaixo, cada evento com a situação e as vagas da escala. */
export function ProximosDias({ hoje, semana }: { hoje: string; semana: { eventos: EventoDaSemana[]; masterclasses: EventoDaSemana[] } | null }) {
  return (
    <section aria-labelledby="proximos-7-dias" className={`${CARTAO} min-w-0 px-5 pt-5 pb-2`}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="proximos-7-dias" className={TITULO_DE_SECAO}>
          Próximos 7 dias
        </h2>
        <Link href="/calendario" className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--ds-tint-text)] hover:underline">
          Calendário
          <ChevronRight size={14} aria-hidden />
        </Link>
      </div>
      {semana === null ? (
        <Aviso tom="perigo" className="my-4">
          Não foi possível carregar os eventos da semana.
        </Aviso>
      ) : (
        <>
          <Semana hoje={hoje} eventos={semana.eventos} />
          {semana.eventos.length === 0 && semana.masterclasses.length === 0 ? (
            <EstadoVazio
              titulo="Nenhum evento nos próximos 7 dias."
              acao={
                <BotaoLink href="/calendario" variante="texto">
                  Abrir calendário
                </BotaoLink>
              }
            />
          ) : (
            <ul className="mt-4">
              {semana.eventos.map((evento) => (
                <Evento key={evento.id} evento={evento} hoje={hoje} />
              ))}
              {semana.masterclasses.length > 0 && (
                <li className="relative flex items-center gap-3 border-t border-[var(--ds-separator)] py-3.5 hover:bg-[var(--ds-fill-4)]">
                  <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--ds-surface-2)] text-[var(--ds-label-2)]">
                    <Presentation size={18} />
                  </span>
                  <Link href="/calendario?mostrar=palestras" className={`min-w-0 flex-1 text-[14px] font-medium text-[var(--ds-label)] ${LINK_QUE_COBRE}`}>
                    {semana.masterclasses.length === 1 ? "1 Masterclass nesta semana" : `${semana.masterclasses.length} Masterclasses nesta semana`}
                  </Link>
                  <ChevronRight size={16} aria-hidden className="shrink-0 text-[var(--ds-label-3)]" />
                </li>
              )}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
