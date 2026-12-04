import { BedDouble, CircleAlert, Clock, Hourglass, type LucideIcon, Plane, Timer, Users } from "lucide-react";
import type { Metadata } from "next";

import { Aviso, BarraDeFiltros, BotaoLink, CabecalhoDaPagina, CARTAO, Chip, EstadoVazio, formatar, SeletorDeFiltro, SeletorDePeriodo } from "@/app/(time)/_componentes/ui";
import { CabecaDaTabela, CelulaDaTabela, ColunaDaTabela, LinhaDaTabela, Tabela } from "@/app/(time)/_componentes/ui/tabela";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";
import { carregarDashboardAgencia } from "@/fluxos/dashboard";
import { dataEmSaoPaulo, lerIntervalo, limitesDoIntervalo, type PedidoEmAberto, type RecorteDaAgencia } from "@/modules/indicadores";

import { AbasDaDashboard, BarraDeProporcao, diaPorExtenso, enderecoCom, type Parametros, texto } from "../_componentes/comum";
import { AcaoDaLinha, ANCORA_DA_LISTA, CabecalhoDaLista, NumeroQueAbreALista, RotuloDeBloco } from "../_componentes/prazos";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Dashboard da agência" };

const CAMINHO = "/dashboard/agencia";

const pedidos = (quantidade: number) => (quantidade === 1 ? "pedido" : "pedidos");
const dias = (quantidade: number) => (quantidade === 1 ? "1 dia" : `${quantidade} dias`);

const LISTA: Record<RecorteDaAgencia | "todos", { titulo: string; vazio: string }> = {
  todos: { titulo: "Pedidos pendentes", vazio: "Nenhum pedido esperando a agência." },
  voos: { titulo: "Voos pendentes", vazio: "Nenhum voo esperando a agência." },
  hospedagens: { titulo: "Hospedagens pendentes", vazio: "Nenhuma hospedagem esperando a agência." },
  andamento: { titulo: "Em andamento", vazio: "Nenhum pedido em andamento na agência." },
  impedimento: { titulo: "Com impedimento", vazio: "Nenhum pedido com impedimento." },
};

const TRAJETO = { IDA_E_VOLTA: "ida e volta", IDA: "só ida", VOLTA: "só volta" } as const;

function Resumo({ icone: Icone, rotulo, valor, children }: { icone: LucideIcon; rotulo: string; valor: string; children: string }) {
  return (
    <div className={`${CARTAO} flex items-center gap-3.5 p-5`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)]">
        <Icone size={20} aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-[var(--ds-label-2)]">{rotulo}</p>
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-[26px] font-semibold leading-[1.2] tracking-[-0.02em] tabular-nums">{valor}</span>
          <span className="sem-caixa-alta text-[13px] text-[var(--ds-label-2)]">{children}</span>
        </p>
      </div>
    </div>
  );
}

function ChipDaAgencia({ pedido }: { pedido: PedidoEmAberto }) {
  if (pedido.andamento === "IMPEDIDO") {
    return (
      <Chip tom="perigo" icone={<CircleAlert size={14} aria-hidden />}>
        Com impedimento
      </Chip>
    );
  }
  if (pedido.andamento === "EM_ANDAMENTO") {
    return (
      <Chip tom="informacao" icone={<Hourglass size={14} aria-hidden />}>
        Em andamento
      </Chip>
    );
  }
  return (
    <Chip tom="neutro" icone={<Clock size={14} aria-hidden />}>
      Aguardando
    </Chip>
  );
}

const enderecoDoPedido = (pedido: PedidoEmAberto) => (pedido.tipo === "VOO" ? `/logistica/voos?evento=${pedido.evento.id}&ref=${pedido.referencia}` : `/logistica/hospedagem?evento=${pedido.evento.id}`);

const textoDaUrl = (valor: string | string[] | undefined) => (typeof valor === "string" ? valor.trim() : "");

export default async function PaginaDaDashboardDaAgencia({ searchParams }: { searchParams: Promise<Parametros> }) {
  await exigirAtor();
  const parametros = await searchParams;
  const agora = new Date();
  // Borda: a URL passa pelo Zod em `lerIntervalo` antes de qualquer consulta. Datas inválidas não viram filtro.
  // `mesAno: false`: `periodo` e `ref` não filtram esta aba. Só início e fim explícitos.
  const leitura = lerIntervalo({ inicio: parametros.inicio, fim: parametros.fim, periodo: parametros.periodo, ref: parametros.ref }, dataEmSaoPaulo(agora), { mesAno: false });
  const intervalo = leitura.ok && leitura.origem !== "ausente" ? leitura.intervalo : null;
  const dashboard = await carregarDashboardAgencia({ polo: texto(parametros.polo), tipo: texto(parametros.tipo), ver: texto(parametros.ver), intervalo }, agora);
  const { indicadores, ver, filtros, opcoes } = dashboard;
  const abrir = (recorte: RecorteDaAgencia) => enderecoCom(CAMINHO, parametros, { ver: ver === recorte ? null : recorte }, ANCORA_DA_LISTA);
  const lista = LISTA[ver ?? "todos"];
  const maior = Math.max(1, ...dashboard.pedidos.map((pedido) => pedido.diasEmAberto));
  const resumoDoPeriodo = intervalo ? ` em eventos de ${intervalo.rotulo}` : "";
  const limites = limitesDoIntervalo(dashboard.hoje);
  const erroDoPeriodo = leitura.ok ? null : `${leitura.motivo} A lista mostra os eventos que ainda vão acontecer.`;
  const inicioDoCampo = intervalo?.inicio ?? textoDaUrl(parametros.inicio);
  const fimDoCampo = intervalo?.fim ?? textoDaUrl(parametros.fim);

  return (
    <>
      <CabecalhoDaPagina
        titulo="Dashboard"
        subtitulo={
          intervalo
            ? `Pedidos de voo e de hospedagem com a agência · eventos que começam de ${intervalo.rotulo}`
            : `Pedidos de voo e de hospedagem com a agência · hoje, ${diaPorExtenso(dashboard.hoje)}`
        }
      />
      <AbasDaDashboard />

      <BarraDeFiltros nomes={["polo", "tipo", "inicio", "fim"]} resultado={`${indicadores.pedidosPendentes} ${pedidos(indicadores.pedidosPendentes)} com a agência${resumoDoPeriodo}`}>
        <SeletorDePeriodo
          key={`${inicioDoCampo}-${fimDoCampo}`}
          inicio={inicioDoCampo}
          fim={fimDoCampo}
          hoje={dashboard.hoje}
          min={limites.min}
          max={limites.max}
          caminho={CAMINHO}
          preservar={{ polo: parametros.polo, tipo: parametros.tipo, ver: parametros.ver }}
          erro={erroDoPeriodo}
          ajudaCriterio="Pelo dia em que o evento começa."
        />
        <SeletorDeFiltro nome="polo" rotulo="Polo" todos="Todos os polos" valor={filtros.polo} opcoes={opcoes.polos.map((polo) => ({ valor: polo.codigo, rotulo: polo.nome }))} />
        <SeletorDeFiltro nome="tipo" rotulo="Tipo" todos="Todos os tipos" valor={filtros.tipo} opcoes={opcoes.tipos.map((tipo) => ({ valor: tipo.sigla, rotulo: tipo.nome }))} />
      </BarraDeFiltros>

      <Aviso tom="informacao" className="mb-5">
        O prazo da agência ainda não foi definido. Por enquanto a tela mostra há quanto tempo cada pedido está aberto, sem marcar atraso.
      </Aviso>

      <RotuloDeBloco titulo={intervalo ? "NO PERÍODO" : "AGORA"}>{intervalo ? `Pedidos dos eventos que começam de ${intervalo.rotulo}.` : "Pedidos dos eventos que ainda vão acontecer."}</RotuloDeBloco>
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <NumeroQueAbreALista
          icone={Plane}
          rotulo="Voos pendentes"
          valor={String(indicadores.voos.pendentes)}
          unidade={pedidos(indicadores.voos.pendentes)}
          contexto={`${indicadores.voos.emitidos} já ${indicadores.voos.emitidos === 1 ? "emitido" : "emitidos"}`}
          href={abrir("voos")}
          escolhido={ver === "voos"}
        />
        <NumeroQueAbreALista
          icone={BedDouble}
          rotulo="Hospedagens pendentes"
          valor={String(indicadores.hospedagens.pendentes)}
          unidade={pedidos(indicadores.hospedagens.pendentes)}
          contexto={`${indicadores.hospedagens.reservadas} já ${indicadores.hospedagens.reservadas === 1 ? "reservada" : "reservadas"}`}
          href={abrir("hospedagens")}
          escolhido={ver === "hospedagens"}
        />
        <NumeroQueAbreALista icone={Hourglass} rotulo="Em andamento" valor={String(indicadores.emAndamento)} unidade={pedidos(indicadores.emAndamento)} contexto="A agência disse que está cuidando" href={abrir("andamento")} escolhido={ver === "andamento"} />
        <NumeroQueAbreALista icone={CircleAlert} rotulo="Com impedimento" valor={String(indicadores.comImpedimento)} unidade={pedidos(indicadores.comImpedimento)} contexto="Esperam uma resposta do time" tom="perigo" href={abrir("impedimento")} escolhido={ver === "impedimento"} />
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Resumo icone={Users} rotulo="Pessoas com pedido pendente" valor={String(indicadores.pessoas)}>
          {`${indicadores.pessoas === 1 ? "pessoa" : "pessoas"} em ${indicadores.pedidosPendentes} ${pedidos(indicadores.pedidosPendentes)} · quem tem voo e hotel conta uma vez`}
        </Resumo>
        <Resumo icone={Timer} rotulo="Tempo em aberto" valor={indicadores.tempo.mediaDias === null ? "—" : String(indicadores.tempo.mediaDias)}>
          {indicadores.tempo.mediaDias === null ? "nenhum pedido aberto" : `${indicadores.tempo.mediaDias === 1 ? "dia" : "dias"} em média · o mais antigo está aberto há ${dias(indicadores.tempo.maiorDias ?? 0)}`}
        </Resumo>
      </div>

      <CabecalhoDaLista
        titulo={lista.titulo}
        quantidade={dashboard.pedidos.length}
        explicacao="O mais antigo primeiro."
        escolha={ver ? { rotulo: lista.titulo, limpar: enderecoCom(CAMINHO, parametros, { ver: null }, ANCORA_DA_LISTA) } : null}
      />
      {dashboard.pedidos.length === 0 ? (
        <section className={CARTAO}>
          {intervalo ? (
            <EstadoVazio titulo="Nenhum resultado com esses filtros." acao={<BotaoLink href={CAMINHO} variante="texto">Limpar filtros</BotaoLink>}>
              Não há pedidos em eventos que começam de {intervalo.rotulo}.
            </EstadoVazio>
          ) : (
            <EstadoVazio titulo={lista.vazio} />
          )}
        </section>
      ) : (
        <Tabela legenda="Pedidos pendentes com a agência" larguraMinima="min-w-[940px]">
          <CabecaDaTabela>
            <ColunaDaTabela>Pedido</ColunaDaTabela>
            <ColunaDaTabela>Pessoa</ColunaDaTabela>
            <ColunaDaTabela>Evento</ColunaDaTabela>
            <ColunaDaTabela>Pedido em</ColunaDaTabela>
            <ColunaDaTabela>Aberto há</ColunaDaTabela>
            <ColunaDaTabela>Agência</ColunaDaTabela>
            <ColunaDaTabela>
              <span className="sr-only">Ação</span>
            </ColunaDaTabela>
          </CabecaDaTabela>
          <tbody>
            {dashboard.pedidos.map((pedido) => (
              <LinhaDaTabela key={pedido.id}>
                <CelulaDaTabela cabecalhoDaLinha>
                  <span className="font-semibold">{pedido.referencia}</span>
                  <span className="sem-caixa-alta block text-[12px] font-normal text-[var(--ds-label-2)]">
                    {pedido.tipo === "VOO" ? `Voo${pedido.trajeto ? ` · ${TRAJETO[pedido.trajeto]}` : ""}` : "Hospedagem"}
                    {pedido.situacao === "ALTERADO" ? " · alterado" : ""}
                  </span>
                </CelulaDaTabela>
                <CelulaDaTabela>
                  {pedido.tipo === "VOO" ? (pedido.pessoaNome ?? "—") : pedido.hospedes.length === 0 ? "Sem hóspedes ainda" : pedido.hospedes.length === 1 ? "1 hóspede" : `${pedido.hospedes.length} hóspedes`}
                  {pedido.rota && <span className="sem-caixa-alta block text-[12px] text-[var(--ds-label-2)]">{pedido.rota}</span>}
                  {pedido.andamento === "IMPEDIDO" && pedido.andamentoMotivo && <span className="sem-caixa-alta block max-w-[280px] text-[12px] text-[var(--ds-red-deep)]">“{pedido.andamentoMotivo}”</span>}
                </CelulaDaTabela>
                <CelulaDaTabela>
                  <span className="font-medium">{pedido.evento.codigo ?? pedido.evento.nome}</span>
                  <span className="block text-[12px] text-[var(--ds-label-2)]">{formatar.periodo(pedido.evento.dataInicio, pedido.evento.dataFim)}</span>
                </CelulaDaTabela>
                <CelulaDaTabela className="tabular-nums">{formatar.dataCurta(pedido.dataSolicitacao)}</CelulaDaTabela>
                <CelulaDaTabela>
                  <span className="flex items-center gap-3">
                    <span className="w-14 shrink-0 font-semibold tabular-nums">{pedido.diasEmAberto === 0 ? "Hoje" : dias(pedido.diasEmAberto)}</span>
                    <BarraDeProporcao parte={pedido.diasEmAberto} total={maior} cor="bg-[var(--viz-1)]" className="w-[90px]" />
                  </span>
                </CelulaDaTabela>
                <CelulaDaTabela>
                  <ChipDaAgencia pedido={pedido} />
                </CelulaDaTabela>
                <CelulaDaTabela className="text-right">
                  <AcaoDaLinha href={enderecoDoPedido(pedido)} sobre={pedido.referencia}>
                    Abrir pedido
                  </AcaoDaLinha>
                </CelulaDaTabela>
              </LinhaDaTabela>
            ))}
          </tbody>
        </Tabela>
      )}
      <p className="mt-3 text-[12.5px] text-[var(--ds-label-2)]">Quando o prazo da agência for definido, entram aqui os avisos de atenção e de atraso, como nas outras abas.</p>
    </>
  );
}
