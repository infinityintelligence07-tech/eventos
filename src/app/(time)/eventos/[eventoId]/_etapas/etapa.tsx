import { ArrowLeft, ArrowRight, CalendarClock, Check, CircleCheck, Lock } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import type { EtapasCarregadas } from "@/fluxos/escalas";
import { type ChaveDaEtapa, type EtapaDoEvento, NOME_DA_ETAPA } from "@/modules/escala";

import { BotaoLink } from "../../../_componentes/ui/botao-link";
import { CARTAO } from "../../../_componentes/ui/classes";
import { dataCurta } from "../../../_componentes/ui/formatos";
import { Chip } from "../../../_componentes/ui/situacao";
import { ChipDoPrazo } from "../../../escalas/_componentes/trilha-visual";
import { hrefDaEtapa } from "./rotas";

// O que toda tela de etapa tem em comum (docs/08 §5.1): o título com o número da etapa, a conferência do que falta
// para o check, o cadeado quando ela ainda não abriu e a barra para ir à etapa anterior ou à seguinte.

const O_QUE_SE_FAZ: Record<ChaveDaEtapa, (comAviao: boolean) => string> = {
  VAGAS: () => "Confirme o número de vagas de cada função. Com as vagas confirmadas, a Escala abre.",
  ESCALA_AVIAO: () => "Preencha o voo de cada pessoa marcada como Avião na Escala. Ao enviar, os voos vão para a aprovação da líder. Esta etapa tem prazo próprio e não espera a Escala.",
  APROVACAO_AVIAO: () => "A líder confere quem vai de avião. Ao aprovar, os voos vão para a agência.",
  VOOS: () => "A agência compra os voos. A etapa ganha o check sozinha quando todos estiverem emitidos, e não segura a Comunicação.",
  ESCALA: (comAviao) =>
    comAviao
      ? "Monte a escala do evento, com todo mundo. Quem vai de avião fica aqui também, e o voo é preenchido na etapa Escala de avião. Ao enviar, a líder aprova quem não vai de avião."
      : "Monte a escala do evento. Ao enviar, ela vai para a aprovação da líder.",
  APROVACAO: () => "A líder confere a escala. Ao aprovar, a etapa ganha o check.",
  COMUNICACAO: () => "Envie a copy de escalação para cada pessoa. A etapa ganha o check sozinha quando todo mundo tiver recebido.",
  LOGISTICA: () => "Hotel da equipe. A etapa ganha o check sozinha quando quem precisa de hotel tiver a reserva registrada pela agência.",
};

export function etapaDa(etapas: EtapasCarregadas, chave: ChaveDaEtapa): EtapaDoEvento | null {
  return etapas.etapas.find((etapa) => etapa.chave === chave) ?? null;
}

function ChipDaEtapa({ etapa }: { etapa: EtapaDoEvento }) {
  if (etapa.estado === "FEITA") return <Chip tom="sucesso" icone={<CircleCheck size={13} aria-hidden />}>{etapa.legenda}</Chip>;
  if (etapa.estado === "TRAVADA") return <Chip tom="neutro" icone={<Lock size={13} aria-hidden />}>Ainda não abriu</Chip>;
  if (etapa.prazo) return <ChipDoPrazo rotulo={`Prazo: ${dataCurta(etapa.prazo.prazo)}`} dias={etapa.prazo.dias} situacao={etapa.prazo.situacao} />;
  if (etapa.liberaEm) return <Chip tom="neutro" icone={<CalendarClock size={13} aria-hidden />}>Libera em {dataCurta(etapa.liberaEm)} · dá para montar antes</Chip>;
  return <Chip tom={etapa.destaque === "ATENCAO" ? "atencao" : "informacao"}>{etapa.legenda}</Chip>;
}

/** "Etapa 2 de 5 · Escala", o prazo e o que se faz nela. `acoes`: links do canto (opcional). */
export function CabecalhoDaEtapa({ etapas, chave, acoes }: { etapas: EtapasCarregadas; chave: ChaveDaEtapa; acoes?: ReactNode }) {
  const etapa = etapaDa(etapas, chave);
  if (!etapa) return null;
  return (
    <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <p className="sem-caixa-alta text-[11.5px] font-semibold tracking-wide text-[var(--ds-label-3)]">
          ETAPA {etapa.numero} DE {etapas.etapas.length}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="text-[22px] font-bold leading-tight tracking-[-0.01em]">{etapa.nome}</h2>
          <ChipDaEtapa etapa={etapa} />
        </div>
        <p className="mt-1 max-w-[78ch] text-[13.5px] text-[var(--ds-label-2)]">{O_QUE_SE_FAZ[chave](etapas.comAviao)}</p>
      </div>
      {acoes}
    </header>
  );
}

/** "Para concluir esta etapa": o que já está certo e o que falta para o check. */
export function ConferenciaDaEtapa({ etapas, chave, className = "mb-5" }: { etapas: EtapasCarregadas; chave: ChaveDaEtapa; className?: string }) {
  const etapa = etapaDa(etapas, chave);
  if (!etapa || etapa.estado === "TRAVADA") return null;
  const certos = etapa.itens.filter((item) => item.ok).length;
  return (
    <section aria-labelledby={`conferencia-${chave}`} className={`${CARTAO} ${className} px-5 py-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`conferencia-${chave}`} className="text-[13px] font-bold">
          {etapa.estado === "FEITA" ? "Etapa concluída" : "Para concluir esta etapa"}
        </h3>
        <Chip tom={certos === etapa.itens.length ? "sucesso" : "atencao"}>
          {certos} de {etapa.itens.length}
        </Chip>
      </div>
      <ul className="mt-2 grid grid-cols-1 gap-x-6 md:grid-cols-2 xl:grid-cols-3">
        {etapa.itens.map((item) => (
          <li key={`${item.texto}-${item.detalhe}`} className="flex items-start gap-3 border-t border-[var(--ds-separator)] py-2.5 first:border-t-0 md:[&:nth-child(2)]:border-t-0 xl:[&:nth-child(3)]:border-t-0">
            {item.ok ? (
              <span className="mt-0.5 grid size-[22px] shrink-0 place-items-center rounded-full bg-[var(--ds-green-soft)] text-[var(--ds-green-deep)]">
                <Check size={13} strokeWidth={3} aria-hidden />
              </span>
            ) : (
              <span aria-hidden className="mt-0.5 size-[22px] shrink-0 rounded-full border-2 border-[var(--ds-orange-deep)]" />
            )}
            <span className="min-w-0">
              <span className="sem-caixa-alta block text-[13.5px] font-semibold">
                <span className="sr-only">{item.ok ? "Certo: " : "Falta: "}</span>
                {item.texto}
              </span>
              <span className={`block text-[12.5px] ${item.ok ? "text-[var(--ds-label-2)]" : "text-[var(--ds-orange-deep)]"}`}>{item.detalhe}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A etapa ainda não abriu: o que falta antes dela. `adiantar`: o que continua liberado mesmo assim (voo e hotel). */
export function EtapaTravada({ etapas, chave, eventoId, adiantar }: { etapas: EtapasCarregadas; chave: ChaveDaEtapa; eventoId: string; adiantar?: ReactNode }) {
  const etapa = etapaDa(etapas, chave);
  if (!etapa || etapa.estado !== "TRAVADA") return null;
  const faltam = etapa.depoisDe.map((anterior) => etapaDa(etapas, anterior)).filter((anterior): anterior is EtapaDoEvento => anterior !== null && anterior.estado !== "FEITA");
  const nomes = etapa.depoisDe.map((anterior) => NOME_DA_ETAPA[anterior]);
  return (
    <section aria-label="Etapa ainda fechada" className="mb-5 rounded-[var(--ds-radius-lg)] border border-dashed border-[var(--ds-separator)] bg-[var(--ds-surface-2)] px-5 py-8 text-center">
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-[var(--ds-surface)] text-[var(--ds-label-2)]">
        <Lock size={24} aria-hidden />
      </span>
      <h3 className="mt-4 text-[16px] font-bold">
        {nomes.length > 1 ? "Esta etapa abre com as duas aprovações" : `Esta etapa abre depois de ${nomes[0]}`}
      </h3>
      <p className="mx-auto mt-1 max-w-[70ch] text-[13.5px] text-[var(--ds-label-2)]">Cada etapa só abre quando a anterior está concluída e com o check.</p>
      <ul className="mx-auto mt-5 grid max-w-[660px] gap-2 text-left">
        {faltam.map((anterior) => (
          <li key={anterior.chave} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--ds-separator)] bg-[var(--ds-surface)] px-4 py-2.5">
            <span className="text-[13.5px]">
              <span className="sem-caixa-alta font-semibold">{anterior.nome}</span> <span className="text-[var(--ds-label-2)]">· {anterior.legenda.toLowerCase()}</span>
            </span>
            <Link href={hrefDaEtapa(eventoId, anterior.chave)} className="inline-flex items-center gap-1 text-[13px] font-semibold text-[var(--ds-tint-text)] hover:underline">
              Ir para {anterior.nome} <ArrowRight size={13} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {adiantar && <p className="mx-auto mt-5 max-w-[70ch] text-[13px] text-[var(--ds-label-2)]">{adiantar}</p>}
    </section>
  );
}

/** A barra do fim da etapa: voltar para a anterior e seguir para a próxima (que só abre com esta concluída). */
export function BarraDaEtapa({ etapas, chave, eventoId }: { etapas: EtapasCarregadas; chave: ChaveDaEtapa; eventoId: string }) {
  const etapa = etapaDa(etapas, chave);
  if (!etapa) return null;
  // A trilha é uma linha só: a anterior e a próxima são as vizinhas, mesmo quando a próxima não depende desta.
  const anterior = etapas.etapas.find((item) => item.numero === etapa.numero - 1) ?? null;
  const proxima = etapas.etapas.find((item) => item.numero === etapa.numero + 1) ?? null;
  const oQueAbreAProxima = !proxima
    ? ""
    : proxima.depoisDe.length > 1
      ? "as duas aprovações estiverem feitas"
      : proxima.depoisDe.includes(chave)
        ? "esta etapa tiver o check"
        : `${NOME_DA_ETAPA[proxima.depoisDe[0] ?? chave]} tiver o check`;
  if (!anterior && !proxima) return null;
  return (
    <nav aria-label="Etapa anterior e próxima" className={`${CARTAO} mt-6 flex flex-wrap items-center justify-between gap-3 px-5 py-4`}>
      {anterior ? (
        <BotaoLink href={hrefDaEtapa(eventoId, anterior.chave)}>
          <ArrowLeft size={15} aria-hidden /> Etapa anterior: {anterior.nome}
        </BotaoLink>
      ) : (
        <span />
      )}
      {proxima &&
        (proxima.estado === "TRAVADA" ? (
          <span className="flex flex-wrap items-center gap-3 text-[13px] text-[var(--ds-label-2)]">
            <span className="inline-flex items-center gap-1.5">
              <Lock size={14} aria-hidden /> {proxima.nome} abre quando {oQueAbreAProxima}.
            </span>
          </span>
        ) : (
          <BotaoLink variante="primario" href={hrefDaEtapa(eventoId, proxima.chave)}>
            Próxima etapa: {proxima.nome} <ArrowRight size={15} aria-hidden />
          </BotaoLink>
        ))}
    </nav>
  );
}
