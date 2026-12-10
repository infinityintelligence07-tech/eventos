import { Hourglass } from "lucide-react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";

import { type EventoNaLista, LIMITES_DAS_DATAS_DA_LISTA, type ListaDeEscalas, listarEscalas, PERIODO_PADRAO_DA_LISTA, PERIODOS_DA_LISTA } from "@/fluxos/escalas";

import { AtalhosDeFiltro, BarraDeFiltros, BuscaDeFiltro, SeletorDeFiltro } from "../_componentes/ui/barra-de-filtros";
import { BotaoLink } from "../_componentes/ui/botao-link";
import { CabecalhoDaPagina } from "../_componentes/ui/cabecalho";
import { Cartao } from "../_componentes/ui/cartao";
import { CARTAO_CLICAVEL, LINK_QUE_COBRE } from "../_componentes/ui/classes";
import { EstadoVazio } from "../_componentes/ui/estados";
import { dataCompleta, dataCurta, nomeCurtoDoEvento as nomeCurto, periodo, quantidadeDe } from "../_componentes/ui/formatos";
import { ChipDaEscala } from "../_componentes/ui/situacao";
import { hrefDaEscalaDoEvento } from "../eventos/[eventoId]/_etapas/rotas";
import { AlternarVisao } from "./_componentes/alternar-visao";
import { FiltroDePeriodo } from "./_componentes/filtro-de-periodo";
import { EtapaAtualNaLista, MiniTrilha } from "./_componentes/mini-trilha";
import { COOKIE_DA_VISAO, visaoEscolhida } from "./_componentes/visao";
import { CabecaDaTabela, CelulaDaTabela, ColunaDaTabela, LinhaDaTabela, Tabela } from "../_componentes/ui/tabela";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Escalas" };

type Parametros = { searchParams: Promise<{ situacao?: string; polo?: string; tipo?: string; periodo?: string; de?: string; ate?: string; busca?: string; masterclass?: string }> };

const FILTROS = ["situacao", "polo", "tipo", "periodo", "de", "ate", "busca", "masterclass"];

/** A frase que diz o que está valendo: as datas escolhidas ou o período de 30, 60 ou 90 dias. */
function oQueEstaValendo(filtros: ListaDeEscalas["filtros"]): string {
  if (filtros.valendo === "periodo") return `Mostrando os eventos dos próximos ${filtros.periodo} dias.`;
  const datas =
    filtros.de && filtros.ate
      ? filtros.de === filtros.ate
        ? `do dia ${dataCompleta(filtros.de)}`
        : `de ${dataCompleta(filtros.de)} até ${dataCompleta(filtros.ate)}`
      : filtros.de
        ? `a partir de ${dataCompleta(filtros.de)}`
        : `até ${dataCompleta(filtros.ate!)}`;
  return `Mostrando os eventos ${datas}. As datas valem no lugar do período de 30, 60 ou 90 dias.`;
}

function acaoDaLinha(statusEscala: string, status: string): string {
  if (status === "CANCELADO" || status === "CONCLUIDO") return "Ver";
  if (statusEscala === "SEM_ESCALA") return "Começar escala";
  if (statusEscala === "RASCUNHO" || statusEscala === "DEVOLVIDA") return "Continuar";
  return "Ver";
}

const ROTULO_DO_DADO = "text-[12px] text-[var(--ds-label-2)]";

// Evento com trilha: o link já vai para a etapa. O endereço sem `?etapa=` só redireciona, e o clique custaria duas
// idas ao servidor. Masterclass não tem trilha e abre a escala inteira.
function hrefDaEscala(evento: EventoNaLista): string {
  return evento.trilha ? hrefDaEscalaDoEvento(evento.id, evento.trilha.abertas) : `/eventos/${evento.id}/escala`;
}

/** Um evento na visão em blocos: nome, código, situação, início, término, local (se houver) e vagas. */
function BlocoDoEvento({ evento }: { evento: EventoNaLista }) {
  return (
    <li className={`min-w-0 rounded-[var(--ds-radius-md)] border border-[var(--ds-separator)] p-3 hover:bg-[var(--ds-surface-1)] ${CARTAO_CLICAVEL}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0">
          <Link href={hrefDaEscala(evento)} className={`font-medium text-[var(--ds-tint-text)] hover:underline ${LINK_QUE_COBRE}`}>
            {nomeCurto(evento)}
          </Link>
          <span className="block text-[12px] text-[var(--ds-label-2)] [font-family:var(--ds-font-mono)]">{evento.codigo ?? "sem código"}</span>
        </p>
        <ChipDaEscala situacao={evento.situacao} />
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[13px]">
        <div>
          <dt className={ROTULO_DO_DADO}>Início</dt>
          <dd className="tabular-nums">{dataCurta(evento.dataInicio)}</dd>
        </div>
        <div>
          <dt className={ROTULO_DO_DADO}>Término</dt>
          <dd className="tabular-nums">{dataCurta(evento.dataFim)}</dd>
        </div>
        {evento.local && (
          <div className="col-span-2">
            <dt className={ROTULO_DO_DADO}>Local</dt>
            <dd>
              {evento.local.nome} · {evento.local.cidade} ({evento.local.uf})
            </dd>
          </div>
        )}
        <div className="col-span-2">
          <dt className={ROTULO_DO_DADO}>Vagas preenchidas</dt>
          <dd className="tabular-nums">{evento.vagas > 0 ? quantidadeDe(evento.preenchidas, evento.vagas) : "Sem vagas ainda"}</dd>
        </div>
      </dl>
    </li>
  );
}

/** Um grupo da visão em blocos (Eventos ou Masterclass): o contador e um bloco por evento. */
function GrupoDeBlocos({ id, titulo, um, varios, itens, largo }: { id: string; titulo: string; um: string; varios: string; itens: EventoNaLista[]; largo: boolean }) {
  return (
    <Cartao
      id={id}
      titulo={titulo}
      acoes={
        <span className="rounded-full bg-[var(--ds-fill-4)] px-2 py-0.5 text-[12px] font-semibold tabular-nums text-[var(--ds-label-2)]">
          {itens.length}
          <span className="sr-only"> {itens.length === 1 ? um : varios}</span>
        </span>
      }
    >
      <ul className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${largo ? "xl:grid-cols-3" : ""}`}>
        {itens.map((evento) => (
          <BlocoDoEvento key={evento.id} evento={evento} />
        ))}
      </ul>
    </Cartao>
  );
}

/**
 * Os mesmos eventos da lista, em blocos. Eventos e Masterclass ficam em grupos separados (a Masterclass não passa por
 * aprovação e são muitas); grupo sem evento não aparece.
 */
function EventosEmBlocos({ eventos }: { eventos: EventoNaLista[] }) {
  const grupos = [
    { id: "blocos-eventos", titulo: "Eventos", um: "evento", varios: "eventos", itens: eventos.filter((evento) => evento.tipoSigla !== "MC") },
    { id: "blocos-masterclasses", titulo: "Masterclass", um: "Masterclass", varios: "Masterclasses", itens: eventos.filter((evento) => evento.tipoSigla === "MC") },
  ].filter((grupo) => grupo.itens.length > 0);
  const sozinho = grupos.length === 1;
  return (
    <section aria-labelledby="eventos-em-blocos">
      <h2 id="eventos-em-blocos" className="sr-only">
        Escalas dos eventos do período, a data mais próxima primeiro
      </h2>
      <div className={`grid grid-cols-1 gap-3 ${sozinho ? "" : "xl:grid-cols-2"}`}>
        {grupos.map((grupo) => (
          <GrupoDeBlocos key={grupo.id} {...grupo} largo={sozinho} />
        ))}
      </div>
    </section>
  );
}

export default async function PaginaEscalas({ searchParams }: Parametros) {
  await exigirAtor();
  const agora = new Date();
  const [lista, preferencias] = await Promise.all([listarEscalas(await searchParams, agora), cookies()]);
  const visao = visaoEscolhida(preferencias.get(COOKIE_DA_VISAO)?.value);
  const { contagem, filtros } = lista;
  const outroFiltro = Boolean(filtros.situacao || filtros.polo || filtros.tipo || filtros.busca || !filtros.esconderMasterclasses);
  const comDatas = filtros.valendo === "datas";
  const algumFiltro = outroFiltro || comDatas;

  return (
    <>
      <CabecalhoDaPagina
        titulo="Escalas"
        subtitulo="Monte e acompanhe a escala de cada evento."
        acoes={
          <BotaoLink href="/escalas/aprovacao" icone={<Hourglass size={18} aria-hidden />}>
            Fila de aprovação
            <span className="rounded-full bg-[var(--ds-fill-4)] px-2 py-0.5 text-[12px] tabular-nums text-[var(--ds-label-2)]">{lista.aguardandoAprovacao}</span>
          </BotaoLink>
        }
      />

      {/* Filtros no topo: valem para as duas visões (blocos e lista), que mostram os mesmos eventos. */}
      {/* A troca de visão fica fixa à direita; quando falta espaço, quem quebra de linha são os filtros. */}
      <div className="flex flex-col gap-x-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <BarraDeFiltros nomes={FILTROS} resultado={lista.eventos.length === 1 ? "1 evento encontrado" : `${lista.eventos.length} eventos encontrados`}>
            <BuscaDeFiltro rotulo="Buscar por código ou nome" placeholder="Buscar por código ou nome" />
            <SeletorDeFiltro nome="polo" rotulo="Polo" todos="Todos" valor={filtros.polo} opcoes={lista.opcoes.polos.map((polo) => ({ valor: polo.codigo, rotulo: polo.nome }))} />
            <SeletorDeFiltro nome="tipo" rotulo="Tipo" todos="Todos" valor={filtros.tipo} opcoes={lista.opcoes.tipos.map((tipo) => ({ valor: tipo.sigla, rotulo: tipo.nome }))} />
            <FiltroDePeriodo
              periodo={filtros.periodo}
              valendo={filtros.valendo}
              de={filtros.de}
              ate={filtros.ate}
              erro={filtros.erroDasDatas}
              periodos={PERIODOS_DA_LISTA}
              periodoPadrao={PERIODO_PADRAO_DA_LISTA}
              limites={LIMITES_DAS_DATAS_DA_LISTA}
            />
          </BarraDeFiltros>
          <p className="mb-4 text-[13px] text-[var(--ds-label-2)]">{oQueEstaValendo(filtros)}</p>
        </div>
        <div className="mb-4 shrink-0">
          <AlternarVisao visao={visao} />
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <AtalhosDeFiltro
          nome="situacao"
          rotulo="Situação da escala"
          opcoes={[
            { valor: "a-montar", rotulo: "A montar", quantidade: contagem["a-montar"] },
            { valor: "aguardando", rotulo: "Aguardando aprovação", quantidade: contagem.aguardando },
            { valor: "nao-aprovadas", rotulo: "Não aprovadas", quantidade: contagem["nao-aprovadas"] },
            { valor: "aprovadas", rotulo: "Aprovadas", quantidade: contagem.aprovadas },
            { valor: "comunicadas", rotulo: "Comunicadas", quantidade: contagem.comunicadas },
            { valor: null, rotulo: "Todas", quantidade: contagem.todas },
          ]}
        />
        <AtalhosDeFiltro
          nome="masterclass"
          rotulo="Masterclasses"
          opcoes={[
            { valor: null, rotulo: "Sem Masterclasses" },
            { valor: "mostrar", rotulo: "Mostrar Masterclasses" },
          ]}
        />
      </div>

      {lista.eventos.length === 0 ? (
        <Cartao espacamento="nenhum">
          {algumFiltro ? (
            <EstadoVazio titulo={comDatas && !outroFiltro ? "Nenhum evento nessas datas." : "Nenhuma escala com esses filtros."} nivel="h2" acao={<BotaoLink href="/escalas" variante="texto">Limpar filtros</BotaoLink>} />
          ) : (
            <EstadoVazio
              titulo={`Nenhum evento nos próximos ${filtros.periodo} dias.`}
              nivel="h2"
              acao={
                filtros.periodo < 90 ? (
                  <BotaoLink href="/escalas?periodo=90" variante="texto">
                    Ver próximos 90 dias
                  </BotaoLink>
                ) : undefined
              }
            />
          )}
        </Cartao>
      ) : visao === "blocos" ? (
        <EventosEmBlocos eventos={lista.eventos} />
      ) : (
        <Tabela legenda="Escalas dos eventos do período, a data mais próxima primeiro">
          <CabecaDaTabela>
            <ColunaDaTabela>Evento</ColunaDaTabela>
            <ColunaDaTabela>Datas</ColunaDaTabela>
            <ColunaDaTabela>Polo</ColunaDaTabela>
            <ColunaDaTabela>Trilha</ColunaDaTabela>
            <ColunaDaTabela>Etapa atual</ColunaDaTabela>
            <ColunaDaTabela>Vagas</ColunaDaTabela>
            <ColunaDaTabela>Situação</ColunaDaTabela>
            <ColunaDaTabela numero>
              <span className="sr-only">Ação</span>
            </ColunaDaTabela>
          </CabecaDaTabela>
          <tbody>
            {lista.eventos.map((evento) => {
              const href = hrefDaEscala(evento);
              const percentual = evento.vagas > 0 ? Math.round((evento.preenchidas / evento.vagas) * 100) : 0;
              return (
                <LinhaDaTabela key={evento.id}>
                  <CelulaDaTabela>
                    <Link href={href} className="font-medium hover:underline">
                      {nomeCurto(evento)}
                    </Link>
                    <span className="block text-[12px] text-[var(--ds-label-2)] [font-family:var(--ds-font-mono)]">{evento.codigo ?? "sem código"}</span>
                  </CelulaDaTabela>
                  <CelulaDaTabela className="whitespace-nowrap">{periodo(evento.dataInicio, evento.dataFim)}</CelulaDaTabela>
                  <CelulaDaTabela>{evento.poloCodigo ?? "—"}</CelulaDaTabela>
                  <CelulaDaTabela>{evento.trilha ? <MiniTrilha trilha={evento.trilha} /> : <span className="text-[var(--ds-label-3)]">—</span>}</CelulaDaTabela>
                  <CelulaDaTabela className="min-w-[150px]">{evento.trilha ? <EtapaAtualNaLista trilha={evento.trilha} /> : <span className="text-[var(--ds-label-3)]">—</span>}</CelulaDaTabela>
                  <CelulaDaTabela className="min-w-[120px]">
                    <span aria-hidden className="mb-1 block h-1.5 rounded-full bg-[var(--ds-fill-3)]">
                      <span className="block h-1.5 rounded-full bg-[var(--ds-brand)]" style={{ width: `${percentual}%` }} />
                    </span>
                    <span className="text-[13px] tabular-nums">
                      {evento.preenchidas} de {evento.vagas}
                    </span>
                  </CelulaDaTabela>
                  <CelulaDaTabela>
                    <ChipDaEscala situacao={evento.situacao} />
                  </CelulaDaTabela>
                  <CelulaDaTabela numero>
                    <BotaoLink href={href} tamanho="pequeno" className="whitespace-nowrap" aria-label={`${acaoDaLinha(evento.statusEscala, evento.status)}: ${evento.codigo ?? evento.nome}`}>
                      {acaoDaLinha(evento.statusEscala, evento.status)}
                    </BotaoLink>
                  </CelulaDaTabela>
                </LinhaDaTabela>
              );
            })}
          </tbody>
        </Tabela>
      )}
    </>
  );
}
