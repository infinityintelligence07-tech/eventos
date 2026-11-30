import { CircleAlert, CircleCheck, Clock, Hourglass, Info, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { situacaoDaEscrita } from "@/fluxos/_base";
import { carregarAprovacaoPorTrilha, type TrilhaNaoEnviada, type TrilhaParaAprovar } from "@/fluxos/escalas";

import { FaixaSomenteLeitura } from "../../_componentes/ui/aviso";
import { BotaoLink } from "../../_componentes/ui/botao-link";
import { CabecalhoDaPagina, Migalha } from "../../_componentes/ui/cabecalho";
import { Cartao } from "../../_componentes/ui/cartao";
import { CARTAO, TITULO_DE_SECAO } from "../../_componentes/ui/classes";
import { EstadoVazio } from "../../_componentes/ui/estados";
import { dataCurta, dataEHora, periodo } from "../../_componentes/ui/formatos";
import { FaixaSemPermissao } from "../../_componentes/ui/permissao";
import { Chip, type TomDoChip } from "../../_componentes/ui/situacao";
import { exigirAtor, permissoesDoAtor } from "../../_servidor/usuario-atual";
import { AprovarOuNaoAprovarTrilha } from "../_componentes/acoes-da-trilha";
import { ChipDoPrazo, SeloDaTrilha, textoDosDias } from "../_componentes/trilha-visual";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Aprovação de escalas" };

// Aprovação por trilha (docs/08 §6.3): cada trilha enviada é um cartão, o prazo mais apertado primeiro.

const BORDA_DO_PRAZO = { NO_PRAZO: "border-l-[var(--ds-tint)]", ATENCAO: "border-l-[var(--ds-orange-deep)]", ATRASADO: "border-l-[var(--ds-red-deep)]" } as const;

function Numero({ rotulo, valor, explicacao, tom, icone }: { rotulo: string; valor: number; explicacao: string; tom: TomDoChip; icone: ReactNode }) {
  const fundo = { neutro: "bg-[var(--ds-fill-4)] text-[var(--ds-label-2)]", informacao: "bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)]", sucesso: "bg-[var(--ds-green-soft)] text-[var(--ds-green-deep)]", atencao: "bg-[var(--ds-orange-soft)] text-[var(--ds-orange-deep)]", perigo: "bg-[var(--ds-red-soft)] text-[var(--ds-red-deep)]" }[valor === 0 ? "neutro" : tom];
  return (
    <div className={`${CARTAO} flex items-center gap-3 p-4`}>
      <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] ${fundo}`}>{icone}</span>
      <div className="min-w-0">
        <p className="text-[12.5px] text-[var(--ds-label-2)]">{rotulo}</p>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <strong className="text-[22px] tabular-nums">{valor}</strong>
          <span className="text-[12.5px] text-[var(--ds-label-3)]">{explicacao}</span>
        </p>
      </div>
    </div>
  );
}

function pessoasDaTrilha(trilha: TrilhaParaAprovar): string {
  if (trilha.pessoas === 0) return "Ninguém nesta trilha.";
  const quantas = trilha.tipo === "COM_VOO" ? `${trilha.pessoas} de avião` : trilha.pessoas === 1 ? "1 pessoa" : `${trilha.pessoas} pessoas`;
  const funcoes = trilha.porFuncao.map(({ funcao, pessoas }) => `${pessoas} em ${funcao}`).join(", ");
  const classificar = trilha.semClassificacao > 0 ? ` · ${trilha.semClassificacao} sem deslocamento definido` : "";
  return `${quantas}: ${funcoes}${classificar}`;
}

function textoDoEnvio(trilha: TrilhaParaAprovar): string {
  if (!trilha.enviadaEm) return "enviada";
  const quem = trilha.enviadaPor ? ` por ${trilha.enviadaPor}` : "";
  const prazo = !trilha.envio ? "" : trilha.envio.noPrazo ? ", no prazo" : trilha.envio.diasDeAtraso === 1 ? ", com 1 dia de atraso" : `, com ${trilha.envio.diasDeAtraso} dias de atraso`;
  return `enviada${quem} em ${dataEHora(trilha.enviadaEm)}${prazo}`;
}

function CartaoDaTrilha({ trilha, podeAgir }: { trilha: TrilhaParaAprovar; podeAgir: boolean }) {
  const codigo = trilha.codigo ?? trilha.nome;
  const idDoTitulo = `fila-${trilha.eventoId}-${trilha.tipo}`;
  const escala = `/eventos/${trilha.eventoId}/escala`;
  const { aprovacao } = trilha;
  return (
    <article aria-labelledby={idDoTitulo} className={`${CARTAO} border-l-4 p-5 ${BORDA_DO_PRAZO[aprovacao.situacao]}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <SeloDaTrilha tipo={trilha.tipo} />
          <h3 id={idDoTitulo} className="text-[16px] font-bold">
            <Link href={escala} className="hover:underline">
              {trilha.nome}
            </Link>
          </h3>
          {trilha.codigo && <span className="text-[13px] text-[var(--ds-label-2)] [font-family:var(--ds-font-mono)]">{trilha.codigo}</span>}
        </div>
        <ChipDoPrazo rotulo={aprovacao.situacao === "ATRASADO" ? `Era até ${dataCurta(aprovacao.prazo)}` : `Aprovar até ${dataCurta(aprovacao.prazo)}`} dias={aprovacao.dias} situacao={aprovacao.situacao} />
      </div>
      <p className="mt-2 text-[14px] text-[var(--ds-label-2)]">
        {periodo(trilha.dataInicio, trilha.dataFim)}
        {trilha.cidade ? ` · ${trilha.cidade}` : ""} · {textoDoEnvio(trilha)}
      </p>

      <dl className="mt-3">
        <dt className="text-[12px] text-[var(--ds-label-3)]">Pessoas</dt>
        <dd className="text-[14px]">{pessoasDaTrilha(trilha)}</dd>
      </dl>

      <div className="mt-3">
        {trilha.pontosDeAtencao.length === 0 ? (
          <p className="inline-flex items-center gap-1.5 text-[13px] text-[var(--ds-label-2)]">
            <CircleCheck size={14} aria-hidden className="text-[var(--ds-green-deep)]" /> Nenhum ponto de atenção.
          </p>
        ) : (
          <ul className="grid gap-1 text-[13px]">
            {trilha.pontosDeAtencao.map((ponto) => (
              <li key={ponto.texto} className="flex items-center gap-1.5">
                {ponto.tom === "atencao" ? <TriangleAlert size={14} aria-hidden className="shrink-0 text-[var(--ds-orange-deep)]" /> : <Info size={14} aria-hidden className="shrink-0 text-[var(--ds-label-2)]" />}
                <span className={ponto.tom === "atencao" ? "text-[var(--ds-orange-deep)]" : "text-[var(--ds-label-2)]"}>{ponto.texto}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--ds-separator)] pt-4">
        <BotaoLink href={escala} aria-label={`Ver a escala de ${codigo}`}>
          Ver escala
        </BotaoLink>
        {podeAgir && <AprovarOuNaoAprovarTrilha eventoId={trilha.eventoId} tipo={trilha.tipo} codigo={codigo} prazoDeEnvio={trilha.prazoDeEnvio} />}
      </div>
    </article>
  );
}

function LinhaNaoEnviada({ trilha }: { trilha: TrilhaNaoEnviada }) {
  const atrasado = trilha.envio.situacao === "ATRASADO";
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--ds-separator)] px-5 py-3 first:border-t-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-[14px] font-semibold">
          {trilha.nome}
          {trilha.codigo ? ` · ${trilha.codigo}` : ""}
        </span>
        <SeloDaTrilha tipo={trilha.tipo} />
        <Chip tom={atrasado ? "perigo" : "atencao"} icone={<Clock size={14} aria-hidden />}>
          {atrasado ? `Envio ${textoDosDias(trilha.envio.dias)} (era até ${dataCurta(trilha.envio.prazo)})` : `Envio vence ${textoDosDias(trilha.envio.dias)}`}
        </Chip>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        <span className="text-[var(--ds-label-2)]">Sua aprovação vence em {dataCurta(trilha.prazoDeAprovacao)}</span>
        <Link href={`/eventos/${trilha.eventoId}/escala`} className="font-medium text-[var(--ds-tint-text)] hover:underline" aria-label={`Ver a escala de ${trilha.codigo ?? trilha.nome}`}>
          Ver escala
        </Link>
      </div>
    </li>
  );
}

export default async function PaginaAprovacao() {
  await exigirAtor();
  const [fila, escrita, permissoes] = await Promise.all([carregarAprovacaoPorTrilha(new Date()), situacaoDaEscrita(), permissoesDoAtor("escala.aprovar")]);
  const podeAprovar = permissoes["escala.aprovar"];
  const { numeros } = fila;

  return (
    <>
      <CabecalhoDaPagina
        migalha={<Migalha itens={[{ rotulo: "Escalas", href: "/escalas" }, { rotulo: "Aprovação de escalas" }]} />}
        titulo="Aprovação de escalas"
        subtitulo="Cada trilha chega separada: quem vai de avião e os demais. Aprovar só registra; nada é enviado às pessoas."
      />
      {!escrita.liberada ? <FaixaSomenteLeitura /> : !podeAprovar && <FaixaSemPermissao permissao="escala.aprovar" />}

      <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-3">
        <Numero rotulo="Aguardando aprovação" valor={numeros.aguardando} explicacao={numeros.aguardando === 1 ? "trilha enviada" : "trilhas enviadas"} tom="informacao" icone={<Hourglass size={20} aria-hidden />} />
        <Numero rotulo="Atrasadas" valor={numeros.atrasadas} explicacao="passaram do prazo de aprovação" tom="perigo" icone={<CircleAlert size={20} aria-hidden />} />
        <Numero rotulo="Vencem em até 2 dias" valor={numeros.vencendo} explicacao="para aprovar hoje ou amanhã" tom="atencao" icone={<Clock size={20} aria-hidden />} />
      </div>

      <section aria-labelledby="para-aprovar" className="mb-6">
        <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="para-aprovar" className={TITULO_DE_SECAO}>
            Para aprovar
          </h2>
          <p className="text-[13px] text-[var(--ds-label-2)]">O prazo mais apertado primeiro.</p>
        </div>
        {fila.paraAprovar.length === 0 ? (
          <Cartao espacamento="nenhum">
            <EstadoVazio
              icone={<CircleCheck size={32} aria-hidden />}
              titulo="Nenhuma trilha esperando aprovação."
              nivel="h3"
              acao={
                <BotaoLink href="/escalas" variante="texto">
                  Ver escalas
                </BotaoLink>
              }
            >
              Quando alguém enviar uma trilha, ela aparece aqui.
            </EstadoVazio>
          </Cartao>
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {fila.paraAprovar.map((trilha) => (
              <CartaoDaTrilha key={`${trilha.eventoId}-${trilha.tipo}`} trilha={trilha} podeAgir={escrita.liberada && podeAprovar} />
            ))}
          </div>
        )}
      </section>

      {fila.naoEnviadas.length > 0 && (
        <section aria-labelledby="nao-enviadas">
          <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 id="nao-enviadas" className={TITULO_DE_SECAO}>
              Ainda não enviadas
            </h2>
            <p className="text-[13px] text-[var(--ds-label-2)]">Trilhas liberadas que não chegaram a você, com o prazo de envio vencendo ou vencido.</p>
          </div>
          <ul className={CARTAO}>
            {fila.naoEnviadas.map((trilha) => (
              <LinhaNaoEnviada key={`${trilha.eventoId}-${trilha.tipo}`} trilha={trilha} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
