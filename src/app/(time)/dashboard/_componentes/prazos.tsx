import { ChevronRight, Clock, type LucideIcon, X } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { CARTAO, EstadoVazio, formatar, TITULO_DE_SECAO } from "@/app/(time)/_componentes/ui";
import { CARTAO_CLICAVEL, LINK_QUE_COBRE } from "@/app/(time)/_componentes/ui/classes";
import { Chip, type TomDoChip } from "@/app/(time)/_componentes/ui/situacao";
import { CabecaDaTabela, CelulaDaTabela, ColunaDaTabela, LinhaDaTabela, Tabela } from "@/app/(time)/_componentes/ui/tabela";
import { ChipDaEtapaFeita, ChipDoEstado, SeloDaTrilha } from "@/app/(time)/escalas/_componentes/trilha-visual";
import type { PrazosDoMes } from "@/fluxos/dashboard";
import { type EtapaRegistrada, type MedidaDePrazo, percentualNoPrazo, rotuloDoPrazo, type SituacaoDePrazo, type TrilhaDoQuadro } from "@/modules/escala";
import { MESES } from "@/modules/indicadores";

// Peças das abas por perfil da Dashboard (doc 08 §4.3 a §4.6): número que abre a lista dos registros que o formam,
// recorte por prazo e as tabelas de trilhas e de etapas feitas. Sem estado do navegador: a escolha fica na URL (`ver`).

export type TomDoNumero = "informacao" | "atencao" | "perigo" | "sucesso" | "neutro";

const AZULEJO: Record<TomDoNumero, string> = {
  informacao: "bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)]",
  atencao: "bg-[var(--ds-orange-soft)] text-[var(--ds-orange-deep)]",
  perigo: "bg-[var(--ds-red-soft)] text-[var(--ds-red-deep)]",
  sucesso: "bg-[var(--ds-green-soft)] text-[var(--ds-green-deep)]",
  neutro: "bg-[var(--ds-surface-2)] text-[var(--ds-label-2)]",
};

/** Âncora da lista: o clique num número leva a página para ela. */
export const ANCORA_DA_LISTA = "registros";

/**
 * Número clicável: o cartão inteiro é o link que troca a lista de baixo pelos registros que formam o número. Clicar
 * no número já escolhido desfaz a escolha.
 */
export function NumeroQueAbreALista({
  icone: Icone,
  rotulo,
  valor,
  unidade,
  contexto,
  tom = "informacao",
  href,
  escolhido = false,
}: {
  icone: LucideIcon;
  rotulo: string;
  /** Texto pronto ("88%", "9", "sem dados"). */
  valor: string;
  unidade?: string;
  contexto: ReactNode;
  tom?: TomDoNumero;
  href: string;
  escolhido?: boolean;
}) {
  const zerado = valor === "0";
  return (
    <div className={`${CARTAO} ${CARTAO_CLICAVEL} px-5 pt-5 pb-3 ${escolhido ? "outline outline-2 -outline-offset-2 outline-[var(--ds-brand)]" : ""}`}>
      <div className="flex items-start gap-3.5">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${AZULEJO[zerado ? "neutro" : tom]}`}>
          <Icone size={20} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-[var(--ds-label-2)]">
            <Link href={href} scroll={false} aria-current={escolhido ? "true" : undefined} className={`hover:text-[var(--ds-label)] ${LINK_QUE_COBRE}`}>
              {rotulo}
              <span className="sr-only">{escolhido ? ". Lista aberta. Clique para fechar." : ". Abrir a lista."}</span>
            </Link>
          </p>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className={`text-[28px] font-semibold leading-[1.2] tracking-[-0.02em] tabular-nums ${zerado ? "text-[var(--ds-label-3)]" : tom === "perigo" ? "text-[var(--ds-red-deep)]" : ""}`}>{valor}</span>
            {unidade && <span className="text-[13px] font-normal text-[var(--ds-label-2)]">{unidade}</span>}
          </p>
        </div>
        <ChevronRight size={16} aria-hidden className={`mt-1 shrink-0 ${escolhido ? "text-[var(--ds-tint-text)]" : "text-[var(--ds-label-3)]"}`} />
      </div>
      <p className="mt-3 border-t border-[var(--ds-separator)] pt-2.5 text-[12px] text-[var(--ds-label-2)]">{contexto}</p>
    </div>
  );
}

/** "AGORA  Trilhas liberadas e ainda não enviadas." */
export function RotuloDeBloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <p className="mb-2.5 flex flex-wrap items-baseline gap-x-2.5 text-[12.5px] text-[var(--ds-label-2)]">
      <span className="text-[12px] font-bold tracking-[0.04em] text-[var(--ds-label-2)]">{titulo}</span>
      <span className="sem-caixa-alta">{children}</span>
    </p>
  );
}

const COR_DO_PRAZO: Record<SituacaoDePrazo, string> = { NO_PRAZO: "bg-[var(--ds-gray)]", ATENCAO: "bg-[var(--ds-orange)]", ATRASADO: "bg-[var(--ds-red)]" };

/**
 * As mesmas trilhas dos cartões de estado, pelo prazo: outro recorte, que não soma com eles. A cor reforça; o texto e
 * o número dizem.
 */
export function FaixaDePrazo({
  titulo,
  explicacao,
  partes,
}: {
  titulo: string;
  explicacao: string;
  partes: { situacao: SituacaoDePrazo; rotulo: string; quantidade: number; href: string; escolhida: boolean }[];
}) {
  const total = partes.reduce((soma, parte) => soma + parte.quantidade, 0);
  return (
    <section aria-label={titulo} className={`${CARTAO} mb-4 px-5 py-4`}>
      <p className="flex flex-wrap items-baseline gap-x-3">
        <span className="text-[14px] font-bold">{titulo}</span>
        <span className="sem-caixa-alta text-[12.5px] text-[var(--ds-label-2)]">{explicacao}</span>
      </p>
      {total > 0 && (
        <div aria-hidden className="mt-3 flex h-2.5 gap-[3px] overflow-hidden rounded-full">
          {partes
            .filter((parte) => parte.quantidade > 0)
            .map((parte) => (
              <span key={parte.situacao} className={`${COR_DO_PRAZO[parte.situacao]} min-w-[4px] rounded-full`} style={{ flex: `${parte.quantidade} 1 0` }} />
            ))}
        </div>
      )}
      <ul className="mt-2.5 grid grid-cols-1 gap-1 sm:grid-cols-3">
        {partes.map((parte) => (
          <li key={parte.situacao}>
            <Link
              href={parte.href}
              scroll={false}
              aria-current={parte.escolhida ? "true" : undefined}
              className={`flex items-center gap-2.5 rounded-[10px] px-2 py-2 hover:bg-[var(--ds-fill-4)] ${parte.escolhida ? "bg-[var(--ds-tint-soft)]" : ""}`}
            >
              <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-full ${COR_DO_PRAZO[parte.situacao]}`} />
              <span className={`text-[18px] font-bold tabular-nums ${parte.quantidade === 0 ? "text-[var(--ds-label-3)]" : ""}`}>{parte.quantidade}</span>
              <span className="sem-caixa-alta text-[13px] text-[var(--ds-label-2)]">{parte.rotulo}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const TOM_DO_PRAZO: Record<SituacaoDePrazo, TomDoChip> = { NO_PRAZO: "neutro", ATENCAO: "atencao", ATRASADO: "perigo" };

/** "Atrasada há 3 dias", "Vence amanhã", "Em 8 dias": os mesmos textos da fila do Painel de controle. */
export function ChipDoPrazoDaEtapa({ dias, situacao }: { dias: number; situacao: SituacaoDePrazo }) {
  return (
    <Chip tom={TOM_DO_PRAZO[situacao]} icone={<Clock size={14} aria-hidden />}>
      {rotuloDoPrazo({ dias, situacao })}
    </Chip>
  );
}

/** Título da lista, com o número escolhido como filtro que dá para tirar. */
export function CabecalhoDaLista({ titulo, quantidade, explicacao, escolha, id = ANCORA_DA_LISTA }: { titulo: string; quantidade: number; explicacao: string; escolha?: { rotulo: string; limpar: string } | null; id?: string }) {
  return (
    <div id={id} className="mb-3 flex scroll-mt-4 flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className={TITULO_DE_SECAO}>
          {titulo} · <span className="tabular-nums">{quantidade}</span>
        </h2>
        <span className="text-[13px] font-normal text-[var(--ds-label-2)]">{explicacao}</span>
      </div>
      {escolha && (
        <Link
          href={escolha.limpar}
          scroll={false}
          className="inline-flex h-[26px] items-center gap-1.5 rounded-full bg-[var(--ds-tint-soft)] px-2.5 text-[12.5px] font-medium text-[var(--ds-tint-text)] hover:underline"
        >
          {escolha.rotulo}
          <X size={13} aria-hidden />
          <span className="sr-only">Tirar o filtro</span>
        </Link>
      )}
    </div>
  );
}

export function EventoNaCelula({ evento }: { evento: { codigo: string | null; nome: string; dataInicio: string; dataFim: string; cidade?: string | null } }) {
  return (
    <>
      <span className="font-semibold">{evento.codigo ?? evento.nome}</span>
      <span className="block text-[12px] font-normal text-[var(--ds-label-2)]">
        {formatar.periodo(evento.dataInicio, evento.dataFim)}
        {evento.cidade ? ` · ${evento.cidade}` : ""}
      </span>
    </>
  );
}

/** Link de ação da linha, no fim: "Continuar escala ›". */
export function AcaoDaLinha({ href, children, sobre }: { href: string; children: ReactNode; sobre: string }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1 whitespace-nowrap text-[13px] font-semibold text-[var(--ds-tint-text)] hover:underline">
      {children}
      <span className="sr-only"> de {sobre}</span>
      <ChevronRight size={14} aria-hidden />
    </Link>
  );
}

const pessoasDaTrilha = (trilha: TrilhaDoQuadro) =>
  trilha.tipo === "COM_VOO" ? (trilha.pessoas === 0 ? "Ninguém de avião" : trilha.pessoas === 1 ? "1 de avião" : `${trilha.pessoas} de avião`) : trilha.evento.vagas > 0 ? `${trilha.evento.preenchidas} de ${trilha.evento.vagas} vagas` : "Vagas não definidas";

/**
 * Trilhas por trás de um número. `modo` diz qual prazo a linha mostra: o de quem monta (envio), o da líder
 * (aprovação), o da líder enquanto a trilha ainda não foi enviada (risco) ou a data em que libera.
 */
export function TabelaDeTrilhas({ trilhas, modo, vazio }: { trilhas: TrilhaDoQuadro[]; modo: "envio" | "aprovacao" | "risco" | "liberacao"; vazio: string }) {
  if (trilhas.length === 0) {
    return (
      <section className={CARTAO}>
        <EstadoVazio titulo={vazio} nivel="h3" />
      </section>
    );
  }
  const colunaDaData = { envio: "Enviar até", aprovacao: "Aprovar até", risco: "Aprovar até", liberacao: "Libera em" }[modo];
  return (
    <Tabela legenda="Trilhas do número escolhido" larguraMinima="min-w-[900px]">
      <CabecaDaTabela>
        <ColunaDaTabela>Evento</ColunaDaTabela>
        <ColunaDaTabela>Trilha</ColunaDaTabela>
        <ColunaDaTabela>{modo === "aprovacao" ? "Enviada" : "Situação"}</ColunaDaTabela>
        <ColunaDaTabela className="whitespace-nowrap">{colunaDaData}</ColunaDaTabela>
        <ColunaDaTabela>Prazo</ColunaDaTabela>
        <ColunaDaTabela>Pessoas</ColunaDaTabela>
        <ColunaDaTabela>
          <span className="sr-only">Ação</span>
        </ColunaDaTabela>
      </CabecaDaTabela>
      <tbody>
        {trilhas.map((trilha) => {
          const prazo = modo === "risco" ? trilha.prazoDaLider : trilha.pendencia;
          const data = modo === "liberacao" ? trilha.marcos.liberacao : (prazo?.prazo ?? null);
          const nome = trilha.evento.codigo ?? trilha.evento.nome;
          const acao =
            modo === "aprovacao"
              ? { href: "/escalas/aprovacao", rotulo: "Abrir aprovação" }
              : { href: `/eventos/${trilha.evento.id}/escala`, rotulo: modo === "risco" || modo === "liberacao" ? "Ver escala" : trilha.estado === "PENDENTE_DE_CRIACAO" ? "Montar escala" : trilha.estado === "DEVOLVIDA" ? "Rever escala" : "Continuar escala" };
          return (
            <LinhaDaTabela key={trilha.chave}>
              <CelulaDaTabela cabecalhoDaLinha className="min-w-[200px]">
                <EventoNaCelula evento={trilha.evento} />
              </CelulaDaTabela>
              <CelulaDaTabela className="whitespace-nowrap">
                <SeloDaTrilha tipo={trilha.tipo} />
              </CelulaDaTabela>
              <CelulaDaTabela>
                {modo === "aprovacao" ? (
                  <>
                    {trilha.enviadaEm ? formatar.dataCurta(trilha.enviadaEm) : "—"}
                    {trilha.enviadaPor ? ` · ${trilha.enviadaPor}` : ""}
                  </>
                ) : (
                  <>
                    <ChipDoEstado estado={trilha.estado} />
                    {trilha.estado === "DEVOLVIDA" && trilha.devolucao?.motivo && (
                      <span className="sem-caixa-alta mt-1 block max-w-[260px] text-[12px] text-[var(--ds-label-2)]">“{trilha.devolucao.motivo}”</span>
                    )}
                  </>
                )}
              </CelulaDaTabela>
              <CelulaDaTabela className="tabular-nums">{data ? formatar.dataCurta(data) : "—"}</CelulaDaTabela>
              <CelulaDaTabela className="whitespace-nowrap">
                {modo === "liberacao" ? <Chip tom="neutro">Sem prazo correndo</Chip> : prazo ? <ChipDoPrazoDaEtapa dias={prazo.dias} situacao={prazo.situacao} /> : "—"}
              </CelulaDaTabela>
              <CelulaDaTabela className="whitespace-nowrap text-[var(--ds-label-2)]">{pessoasDaTrilha(trilha)}</CelulaDaTabela>
              <CelulaDaTabela className="text-right">
                <AcaoDaLinha href={acao.href} sobre={nome}>
                  {acao.rotulo}
                </AcaoDaLinha>
              </CelulaDaTabela>
            </LinhaDaTabela>
          );
        })}
      </tbody>
    </Tabela>
  );
}

const ROTULO_DA_ETAPA: Record<EtapaRegistrada["acao"], string> = { ENVIADA_APROVACAO: "Enviada em", APROVADA: "Aprovada em", DEVOLVIDA: "Não aprovada em" };

/** Etapas feitas no mês por trás de um número: quando, por quem e se cumpriu o prazo que valia no dia. */
export function TabelaDeEtapas({ etapas, acao, vazio }: { etapas: EtapaRegistrada[]; acao: EtapaRegistrada["acao"]; vazio: string }) {
  if (etapas.length === 0) {
    return (
      <section className={CARTAO}>
        <EstadoVazio titulo={vazio} nivel="h3" />
      </section>
    );
  }
  const devolucao = acao === "DEVOLVIDA";
  return (
    <Tabela legenda="Etapas feitas no mês" larguraMinima="min-w-[860px]">
      <CabecaDaTabela>
        <ColunaDaTabela>Evento</ColunaDaTabela>
        <ColunaDaTabela>Trilha</ColunaDaTabela>
        <ColunaDaTabela>{ROTULO_DA_ETAPA[acao]}</ColunaDaTabela>
        <ColunaDaTabela>{devolucao ? "Motivo" : "O prazo era"}</ColunaDaTabela>
        <ColunaDaTabela>{devolucao ? "Hoje" : "Resultado"}</ColunaDaTabela>
        <ColunaDaTabela>
          <span className="sr-only">Ação</span>
        </ColunaDaTabela>
      </CabecaDaTabela>
      <tbody>
        {etapas.map((etapa) => (
          <LinhaDaTabela key={`${etapa.trilhaId}-${etapa.dia}`}>
            <CelulaDaTabela cabecalhoDaLinha className="min-w-[200px]">
              <EventoNaCelula evento={etapa.evento} />
            </CelulaDaTabela>
            <CelulaDaTabela className="whitespace-nowrap">
              <SeloDaTrilha tipo={etapa.tipo} />
            </CelulaDaTabela>
            <CelulaDaTabela className="whitespace-nowrap">
              {formatar.dataCurta(etapa.dia)}
              {etapa.por ? ` · ${etapa.por}` : ""}
            </CelulaDaTabela>
            <CelulaDaTabela className={devolucao ? "sem-caixa-alta max-w-[320px] text-[13px]" : "tabular-nums"}>{devolucao ? (etapa.motivo ? `“${etapa.motivo}”` : "—") : etapa.prazo ? formatar.dataCurta(etapa.prazo) : "—"}</CelulaDaTabela>
            <CelulaDaTabela className="whitespace-nowrap">
              {devolucao ? (
                etapa.statusAtual === "DEVOLVIDA" ? (
                  <Chip tom="atencao">Ainda com o time</Chip>
                ) : (
                  <Chip tom="informacao">Já reenviada</Chip>
                )
              ) : etapa.noPrazo === null || etapa.diasDeAtraso === null ? (
                "—"
              ) : (
                <ChipDaEtapaFeita noPrazo={etapa.noPrazo} diasDeAtraso={etapa.diasDeAtraso} />
              )}
            </CelulaDaTabela>
            <CelulaDaTabela className="text-right">
              <AcaoDaLinha href={`/eventos/${etapa.evento.id}/escala`} sobre={etapa.evento.codigo ?? etapa.evento.nome}>
                Ver escala
              </AcaoDaLinha>
            </CelulaDaTabela>
          </LinhaDaTabela>
        ))}
      </tbody>
    </Tabela>
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Textos dos números do mês.

/** "88%" ou "sem dados" (nunca 0% nem 100% quando não há o que medir). */
export const textoDoPercentual = (medida: MedidaDePrazo): string => {
  const valor = percentualNoPrazo(medida);
  return valor === null ? "sem dados" : `${valor}%`;
};

/** "7 de 8": as que cumpriram o prazo, das que têm prazo registrado. */
export const parteDoPercentual = (medida: MedidaDePrazo): string | undefined => (medida.noPrazo + medida.comAtraso > 0 ? `${medida.noPrazo} de ${medida.noPrazo + medida.comAtraso}` : undefined);

/** "7 no prazo · 1 com atraso". */
export const noPrazoEComAtraso = (medida: MedidaDePrazo): string => (medida.total === 0 ? "Nenhuma neste mês" : `${medida.noPrazo} no prazo · ${medida.comAtraso} com atraso`);

const maiuscula = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

/** "novembro" (o mês de hoje) e "Outubro: 75% (6 de 8)" (a comparação). */
export function mesesDosPrazos(mes: PrazosDoMes, medida: (cumprimento: PrazosDoMes["cumprimento"]) => MedidaDePrazo) {
  const nome = (numero: number | null) => MESES[(numero ?? 1) - 1]!;
  const anterior = medida(mes.anterior.cumprimento);
  const parte = parteDoPercentual(anterior);
  return {
    mes: nome(mes.periodo.mes),
    anterior: `${maiuscula(nome(mes.anterior.periodo.mes))}: ${textoDoPercentual(anterior)}${parte ? ` (${parte})` : ""}`,
  };
}
