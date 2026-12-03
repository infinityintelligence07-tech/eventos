import { ChevronLeft, ChevronRight, CircleCheck, CircleDashed, Clock, Contact, MapPin, Plane, Users, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import {
  AtalhosDeFiltro,
  BarraDeFiltros,
  CabecalhoDaPagina,
  CARTAO,
  EstadoVazio,
  formatar,
  SeletorDeFiltro,
  TITULO_DE_CARTAO,
  TITULO_DE_SECAO,
} from "@/app/(time)/_componentes/ui";
import { CabecaDaTabela, CelulaDaTabela, ColunaDaTabela, LinhaDaTabela, RodapeDaTabela, Tabela } from "@/app/(time)/_componentes/ui/tabela";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";
import { carregarDashboardGeral } from "@/fluxos/dashboard";
import { type IndicadoresGerais, periodoAnterior, periodoDoMes, periodoSeguinte } from "@/modules/indicadores";

import { AbasDaDashboard, BarraDeProporcao, enderecoCom, LinhaDeResumo, LinkDoCartao, NumeroDaDashboard, type Parametros, reais, texto, variacao } from "./_componentes/comum";
import { CustosDoAno } from "./_componentes/custos-do-ano";
import { ANCORA_DA_GESTAO, GestaoDosEventos } from "./_componentes/gestao";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dashboard" };

const CAMINHO = "/dashboard";
const EVENTOS_VISIVEIS = 8;

const plural = (quantidade: number, um: string, varios: string) => `${quantidade.toLocaleString("pt-BR")} ${quantidade === 1 ? um : varios}`;
const porcento = (parte: number, total: number) => (total > 0 ? `${Math.round((parte / total) * 100)}%` : "—");

function EscalasDoPeriodo({ indicadores }: { indicadores: IndicadoresGerais }) {
  const { escalas, eventos, periodo } = indicadores;
  const situacoes = [
    { rotulo: "Aprovadas e comunicadas", quantidade: escalas.feitas, cor: "bg-[var(--ds-green)]", texto: "text-[var(--ds-green-deep)]", Icone: CircleCheck },
    { rotulo: "Aguardando aprovação", quantidade: escalas.aguardando, cor: "bg-[var(--ds-orange)]", texto: "text-[var(--ds-orange-deep)]", Icone: Clock },
    { rotulo: "Em montagem", quantidade: escalas.emMontagem, cor: "bg-[var(--viz-1)]", texto: "text-[var(--ds-tint-text)]", Icone: Users },
    { rotulo: "Sem escala", quantidade: escalas.semEscala, cor: "bg-[var(--ds-gray)]", texto: "text-[var(--ds-label-2)]", Icone: CircleDashed },
  ];
  return (
    <section aria-labelledby="escalas-do-periodo-titulo" className={`${CARTAO} min-w-0 p-5`}>
      <h2 id="escalas-do-periodo-titulo" className={TITULO_DE_CARTAO}>
        Escalas {periodo.tipo === "mes" ? "do mês" : "do ano"}
      </h2>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2.5">
        <span className="text-[28px] font-semibold leading-[1.2] tracking-[-0.02em] tabular-nums">{eventos.toLocaleString("pt-BR")}</span>
        <span className="text-[13px] font-normal text-[var(--ds-label-2)]">{eventos === 1 ? "evento" : "eventos"}</span>
      </p>
      {eventos > 0 && (
        <div aria-hidden className="mt-3 flex h-3 gap-[2px] overflow-hidden rounded-[4px]">
          {situacoes
            .filter((situacao) => situacao.quantidade > 0)
            .map((situacao) => (
              <span key={situacao.rotulo} className={`${situacao.cor} min-w-[3px]`} style={{ flex: `${situacao.quantidade} 1 0` }} />
            ))}
        </div>
      )}
      <ul className="mt-3 divide-y divide-[var(--ds-separator)]">
        {situacoes.map(({ rotulo, quantidade, texto: cor, Icone }) => (
          <li key={rotulo} className="flex items-center gap-2.5 py-2.5 text-[13px]">
            <Icone size={16} aria-hidden className={`shrink-0 ${cor}`} />
            <span className="min-w-0 flex-1">{rotulo}</span>
            <span className="font-medium tabular-nums">{quantidade.toLocaleString("pt-BR")}</span>
            <span className="w-10 text-right text-[12px] text-[var(--ds-label-2)] tabular-nums">{porcento(quantidade, eventos)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-1 space-y-2 border-t border-[var(--ds-separator)] pt-3">
        <LinhaDeResumo rotulo="Vagas preenchidas" valor={escalas.vagas > 0 ? `${formatar.quantidadeDe(escalas.preenchidas, escalas.vagas)} · ${porcento(escalas.preenchidas, escalas.vagas)}` : "—"} />
      </dl>
    </section>
  );
}

function VoosDoPeriodo({ indicadores }: { indicadores: IndicadoresGerais }) {
  const { voos } = indicadores;
  const situacoes = [
    { rotulo: "Compradas", quantidade: voos.comprados, cor: "bg-[var(--ds-green)]" },
    { rotulo: "Aguardando a agência", quantidade: voos.aguardando, cor: "bg-[var(--ds-orange)]" },
    { rotulo: "Canceladas", quantidade: voos.cancelados, cor: "bg-[var(--ds-gray)]" },
  ];
  const validos = voos.pedidos - voos.cancelados;
  return (
    <section aria-labelledby="voos-do-periodo-titulo" className={`${CARTAO} min-w-0 p-5`}>
      <div className="flex items-start justify-between gap-3">
        <h2 id="voos-do-periodo-titulo" className={TITULO_DE_CARTAO}>
          Voos
        </h2>
        <LinkDoCartao href="/logistica/voos">Abrir Voos</LinkDoCartao>
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2.5">
        <span className="text-[28px] font-semibold leading-[1.2] tracking-[-0.02em] tabular-nums">{voos.pedidos.toLocaleString("pt-BR")}</span>
        <span className="text-[13px] font-normal text-[var(--ds-label-2)]">{voos.pedidos === 1 ? "passagem pedida à agência" : "passagens pedidas à agência"}</span>
      </p>
      <ul className="mt-3 space-y-3">
        {situacoes.map((situacao) => (
          <li key={situacao.rotulo}>
            <p className="flex items-baseline justify-between gap-3 text-[13px]">
              <span>{situacao.rotulo}</span>
              <span className="font-medium tabular-nums">{situacao.quantidade.toLocaleString("pt-BR")}</span>
            </p>
            <BarraDeProporcao parte={situacao.quantidade} total={voos.pedidos} cor={situacao.cor} className="mt-1.5" />
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-2 border-t border-[var(--ds-separator)] pt-3">
        <LinhaDeResumo rotulo="Antecedência média do pedido" valor={voos.antecedenciaMediaDias === null ? "—" : plural(voos.antecedenciaMediaDias, "dia", "dias")} />
        <LinhaDeResumo
          rotulo={`Pedidas com menos de ${voos.prazoDias} dias`}
          valor={validos > 0 ? formatar.quantidadeDe(voos.depoisDoPrazo, validos) : "—"}
          tom={voos.depoisDoPrazo > 0 ? "atencao" : "neutro"}
        />
        <LinhaDeResumo rotulo="Valor médio da passagem" valor={voos.valorMedioCentavos === null ? "—" : reais(voos.valorMedioCentavos)} />
        <LinhaDeResumo rotulo="Gasto com voos" valor={reais(voos.gastoCentavos)} />
      </dl>
    </section>
  );
}

function PorPolo({ indicadores }: { indicadores: IndicadoresGerais }) {
  const { porPolo, periodo } = indicadores;
  if (porPolo.length === 0) return null;
  const maior = Math.max(...porPolo.map((polo) => polo.custoCentavos));
  return (
    <section aria-labelledby="por-polo-titulo" className="mt-6">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3">
        <h2 id="por-polo-titulo" className={TITULO_DE_SECAO}>
          Por polo
        </h2>
        <span className="text-[13px] font-normal text-[var(--ds-label-2)]">{periodo.rotulo}</span>
      </div>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {porPolo.map((polo) => (
          <li key={polo.codigo ?? "sem-polo"} className={`${CARTAO} p-5`}>
            <p className="flex items-center gap-2 text-[14px] font-medium">
              <MapPin size={16} aria-hidden className="shrink-0 text-[var(--ds-tint-text)]" />
              {polo.nome}
            </p>
            <p className="mt-2 text-[12px] text-[var(--ds-label-2)]">
              {plural(polo.eventos, "evento", "eventos")} · {plural(polo.escalasFeitas, "escala feita", "escalas feitas")}
            </p>
            <BarraDeProporcao parte={polo.custoCentavos} total={maior} cor="bg-[var(--viz-1)]" className="mt-2.5" />
            <p className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="text-[15px] font-semibold tabular-nums">{reais(polo.custoCentavos)}</span>
              {polo.custoPorEventoCentavos !== null && <span className="text-[12px] font-normal text-[var(--ds-label-2)] tabular-nums">{reais(polo.custoPorEventoCentavos)} por evento</span>}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function CustoPorEvento({ indicadores, parametros }: { indicadores: IndicadoresGerais; parametros: Parametros }) {
  const { custoPorEvento, custos } = indicadores;
  const todos = texto(parametros.eventos) === "todos";
  const visiveis = todos ? custoPorEvento : custoPorEvento.slice(0, EVENTOS_VISIVEIS);
  const maior = custoPorEvento[0]?.totalCentavos ?? 0;
  return (
    <div id="custo-por-evento" className="min-w-0 scroll-mt-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className={TITULO_DE_SECAO}>Custo por evento</h2>
        <span className="text-[13px] font-normal text-[var(--ds-label-2)]">Maior custo primeiro</span>
      </div>
      <Tabela
        legenda="Custo por evento no período"
        larguraMinima="min-w-[660px]"
        rodape={
          <RodapeDaTabela mostrando={visiveis.length} total={custoPorEvento.length}>
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-medium text-[var(--ds-label)] tabular-nums">Total do período: {reais(custos.totalCentavos)}</span>
              {custoPorEvento.length > EVENTOS_VISIVEIS && (
                <LinkDoCartao href={enderecoCom(CAMINHO, parametros, { eventos: todos ? null : "todos" }, "custo-por-evento")} scroll={false}>
                  {todos ? "Mostrar só os maiores" : `Ver os ${custoPorEvento.length.toLocaleString("pt-BR")} eventos`}
                </LinkDoCartao>
              )}
            </span>
          </RodapeDaTabela>
        }
      >
        <CabecaDaTabela>
          <ColunaDaTabela>Evento</ColunaDaTabela>
          <ColunaDaTabela numero>Staffs</ColunaDaTabela>
          <ColunaDaTabela numero className="whitespace-nowrap">Custos do staff</ColunaDaTabela>
          <ColunaDaTabela numero>Voos</ColunaDaTabela>
          <ColunaDaTabela numero>Hospedagem</ColunaDaTabela>
          <ColunaDaTabela numero>Total</ColunaDaTabela>
        </CabecaDaTabela>
        <tbody>
          {visiveis.map((evento) => (
            <LinhaDaTabela key={evento.id}>
              <CelulaDaTabela cabecalhoDaLinha>
                <Link href={`/eventos/${evento.id}/custos`} className="text-[var(--ds-tint-text)] hover:underline">
                  {evento.codigo ?? evento.nome}
                </Link>
                <span className="block text-[12px] font-normal text-[var(--ds-label-2)]">
                  {formatar.periodo(evento.dataInicio, evento.dataFim)}
                  {evento.poloNome ? ` · ${evento.poloNome}` : ""}
                </span>
              </CelulaDaTabela>
              <CelulaDaTabela numero>{evento.pessoas.toLocaleString("pt-BR")}</CelulaDaTabela>
              <CelulaDaTabela numero>{evento.staffCentavos > 0 ? reais(evento.staffCentavos) : "—"}</CelulaDaTabela>
              <CelulaDaTabela numero>{evento.voosCentavos > 0 ? reais(evento.voosCentavos) : "—"}</CelulaDaTabela>
              <CelulaDaTabela numero>{evento.hospedagemCentavos > 0 ? reais(evento.hospedagemCentavos) : "—"}</CelulaDaTabela>
              <CelulaDaTabela numero>
                <span className="font-medium">{reais(evento.totalCentavos)}</span>
                <BarraDeProporcao parte={evento.totalCentavos} total={maior} cor="bg-[var(--viz-1)]" className="mt-1.5 ml-auto h-1 w-20" />
              </CelulaDaTabela>
            </LinhaDaTabela>
          ))}
        </tbody>
      </Tabela>
    </div>
  );
}

export default async function PaginaDaDashboard({ searchParams }: { searchParams: Promise<Parametros> }) {
  await exigirAtor();
  const parametros = await searchParams;
  const { indicadores, gestao, opcoes, filtros } = await carregarDashboardGeral(
    { periodo: texto(parametros.periodo), ref: texto(parametros.ref), polo: texto(parametros.polo), tipo: texto(parametros.tipo), ver: texto(parametros.ver) },
    new Date(),
  );
  const { periodo, escalas, voos, custos, comparacoes, eventos } = indicadores;
  const noMes = periodo.tipo === "mes";
  const poloEscolhido = opcoes.polos.find((polo) => polo.codigo === filtros.polo)?.nome;
  const tipoEscolhido = opcoes.tipos.find((tipo) => tipo.sigla === filtros.tipo)?.nome;
  const referencia = (alvo: { referencia: string }) => enderecoCom(CAMINHO, parametros, { ref: alvo.referencia, eventos: null });

  return (
    <>
      <CabecalhoDaPagina
        titulo="Dashboard"
        subtitulo={[periodo.rotulo, poloEscolhido ?? "todos os polos", tipoEscolhido, `${plural(eventos, "evento", "eventos")} no ${noMes ? "mês" : "ano"}`].filter(Boolean).join(" · ")}
      />
      <AbasDaDashboard />

      <BarraDeFiltros nomes={["polo", "tipo"]} resultado={`${plural(eventos, "evento", "eventos")} em ${periodo.rotulo}`}>
        <AtalhosDeFiltro
          nome="periodo"
          rotulo="Período"
          estilo="segmentado"
          opcoes={[
            { valor: null, rotulo: "Mês" },
            { valor: "ano", rotulo: "Ano" },
          ]}
        />
        <nav aria-label={noMes ? "Mês" : "Ano"} className="inline-flex h-10 items-center rounded-[10px] border border-[var(--ds-separator)] bg-[var(--ds-surface)]">
          <Link href={referencia(periodoAnterior(periodo))} aria-label={noMes ? "Mês anterior" : "Ano anterior"} className="flex h-full w-9 items-center justify-center rounded-l-[10px] text-[var(--ds-label-2)] hover:bg-[var(--ds-fill-4)]">
            <ChevronLeft size={16} aria-hidden />
          </Link>
          <span aria-live="polite" className="min-w-[132px] px-1 text-center text-[14px] font-medium text-[var(--ds-tint-text)]">
            {periodo.rotulo}
          </span>
          <Link href={referencia(periodoSeguinte(periodo))} aria-label={noMes ? "Próximo mês" : "Próximo ano"} className="flex h-full w-9 items-center justify-center rounded-r-[10px] text-[var(--ds-label-2)] hover:bg-[var(--ds-fill-4)]">
            <ChevronRight size={16} aria-hidden />
          </Link>
        </nav>
        <SeletorDeFiltro nome="polo" rotulo="Polo" todos="Todos" valor={filtros.polo} opcoes={opcoes.polos.map((polo) => ({ valor: polo.codigo, rotulo: polo.nome }))} />
        <SeletorDeFiltro nome="tipo" rotulo="Tipo" todos="Todos" valor={filtros.tipo} opcoes={opcoes.tipos.map((tipo) => ({ valor: tipo.sigla, rotulo: tipo.nome }))} />
      </BarraDeFiltros>

      <GestaoDosEventos
        gestao={gestao}
        periodo={periodo}
        abrir={(recorte) => enderecoCom(CAMINHO, parametros, { ver: gestao.ver === recorte ? null : recorte }, ANCORA_DA_GESTAO)}
        limpar={enderecoCom(CAMINHO, parametros, { ver: null }, ANCORA_DA_GESTAO)}
      />

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <NumeroDaDashboard
          icone={Users}
          rotulo="Escalas feitas"
          valor={escalas.feitas.toLocaleString("pt-BR")}
          unidade={`de ${plural(eventos, "evento", "eventos")}`}
          detalhe={eventos > 0 ? `${porcento(escalas.feitas, eventos)} dos eventos` : "Nenhum evento no período"}
          variacao={variacao(comparacoes.escalasFeitas.atual, comparacoes.escalasFeitas.anterior, comparacoes.escalasFeitas.rotuloDoAnterior, true)}
        />
        <NumeroDaDashboard
          icone={Plane}
          rotulo="Voos pedidos"
          valor={voos.pedidos.toLocaleString("pt-BR")}
          unidade={voos.pedidos === 1 ? "passagem" : "passagens"}
          detalhe={plural(voos.comprados, "comprada", "compradas")}
          variacao={variacao(comparacoes.voosPedidos.atual, comparacoes.voosPedidos.anterior, comparacoes.voosPedidos.rotuloDoAnterior, null)}
        />
        <NumeroDaDashboard
          icone={Wallet}
          rotulo={noMes ? "Custo do mês" : "Custo do ano"}
          valor={reais(custos.totalCentavos)}
          detalhe={custos.porEventoCentavos === null ? "Nenhum evento no período" : `${reais(custos.porEventoCentavos)} por evento`}
          variacao={variacao(comparacoes.custoCentavos.atual, comparacoes.custoCentavos.anterior, comparacoes.custoCentavos.rotuloDoAnterior, false, reais)}
        />
        <NumeroDaDashboard
          icone={Contact}
          rotulo="Staffs servindo"
          valor={indicadores.pessoas.toLocaleString("pt-BR")}
          unidade={indicadores.pessoas === 1 ? "pessoa" : "pessoas"}
          detalhe={plural(indicadores.participacoes, "participação", "participações")}
          variacao={variacao(comparacoes.pessoas.atual, comparacoes.pessoas.anterior, comparacoes.pessoas.rotuloDoAnterior, null)}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <CustosDoAno custos={indicadores.custosDoAno} mesSelecionado={periodo.mes} enderecoDoMes={(mes) => enderecoCom(CAMINHO, parametros, { periodo: null, ref: periodoDoMes(periodo.ano, mes).referencia, eventos: null })} />
        <EscalasDoPeriodo indicadores={indicadores} />
      </div>

      <div className="mt-6 grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {eventos === 0 ? (
          <section className={CARTAO}>
            <EstadoVazio titulo={`Nenhum evento em ${periodo.rotulo}${filtros.polo || filtros.tipo ? " com esses filtros" : ""}.`} nivel="h2" />
          </section>
        ) : (
          <CustoPorEvento indicadores={indicadores} parametros={parametros} />
        )}
        <div className="xl:mt-[37px]">
          <VoosDoPeriodo indicadores={indicadores} />
        </div>
      </div>

      <PorPolo indicadores={indicadores} />
    </>
  );
}
