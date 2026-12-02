import { CircleAlert, CircleCheck, Plane, Users } from "lucide-react";

import { CARTAO, Chip, EstadoVazio, TITULO_DE_SECAO } from "@/app/(time)/_componentes/ui";
import { CabecaDaTabela, CelulaDaTabela, ColunaDaTabela, LinhaDaTabela, Tabela } from "@/app/(time)/_componentes/ui/tabela";
import { ChipDoEstado, IconeDaTrilha } from "@/app/(time)/escalas/_componentes/trilha-visual";
import type { EventoDaGestao, GestaoDaDashboard } from "@/fluxos/dashboard";
import type { RecorteDaGestao } from "@/modules/escala";
import type { Periodo } from "@/modules/indicadores";

import { BarraDeProporcao } from "./comum";
import { AcaoDaLinha, CabecalhoDaLista, ChipDoPrazoDaEtapa, EventoNaCelula, NumeroQueAbreALista, parteDoPercentual, textoDoPercentual } from "./prazos";

// Bloco "Escalas e logística dos eventos", no topo da aba Geral (doc 08 §4.6): eventos distintos em cada indicador.
// O mesmo evento pode aparecer em mais de um cartão; os cartões não se somam.

export const ANCORA_DA_GESTAO = "eventos-do-numero";

const eventos = (quantidade: number) => (quantidade === 1 ? "evento" : "eventos");

const LISTA: Record<RecorteDaGestao, { titulo: string; explicacao: string }> = {
  "escala-pendente": { titulo: "Eventos com escala pendente", explicacao: "Alguma escala já liberou e ainda não foi aprovada." },
  "escala-atrasada": { titulo: "Eventos com escala atrasada", explicacao: "Envio ou aprovação de alguma escala fora do prazo." },
  "logistica-pendente": { titulo: "Eventos com logística pendente", explicacao: "Voo ou hospedagem pedidos, esperando a agência confirmar." },
  concluidos: { titulo: "Eventos concluídos", explicacao: "Todas as etapas da trilha do evento com o check, da confirmação das vagas à logística." },
};

function Medida({ rotulo, valor, detalhe, parte, total }: { rotulo: string; valor: string; detalhe: string; parte?: number; total?: number }) {
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-[var(--ds-label-2)]">{rotulo}</p>
      <p className="flex flex-wrap items-baseline gap-x-2.5">
        <span className={`text-[24px] font-bold tabular-nums ${valor === "sem dados" ? "text-[var(--ds-label-3)]" : ""}`}>{valor}</span>
        <span className="sem-caixa-alta text-[12.5px] text-[var(--ds-label-2)]">{detalhe}</span>
      </p>
      {parte !== undefined && total !== undefined && total > 0 && <BarraDeProporcao parte={parte} total={total} cor="bg-[var(--ds-green)]" className="mt-2 max-w-[320px]" />}
    </div>
  );
}

function logisticaDoEvento(evento: EventoDaGestao): string {
  const voos = evento.voos.deAviao > 0 ? `${evento.voos.emitidos} de ${evento.voos.deAviao} ${evento.voos.deAviao === 1 ? "voo emitido" : "voos emitidos"}` : "Ninguém de avião";
  const hotel = evento.hotel.precisam > 0 ? `hotel de ${evento.hotel.comReserva} de ${evento.hotel.precisam}` : "sem hotel";
  return `${voos} · ${hotel}`;
}

export function GestaoDosEventos({ gestao, periodo, abrir, limpar }: { gestao: GestaoDaDashboard; periodo: Periodo; abrir: (recorte: RecorteDaGestao) => string; limpar: string }) {
  const { numeros, cumprimento, ver } = gestao;
  const comAtraso = cumprimento.envios.comAtraso + cumprimento.aprovacoes.comAtraso;
  const plural = (quantidade: number, um: string, varios: string) => `${quantidade} ${quantidade === 1 ? um : varios}`;
  return (
    <>
      <section aria-labelledby="gestao-titulo" className={`${CARTAO} mb-4 p-5 md:p-6`}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 id="gestao-titulo" className={TITULO_DE_SECAO}>
            Escalas e logística dos eventos
          </h2>
          <span className="text-[13px] font-normal text-[var(--ds-label-2)]">Eventos que ainda vão acontecer, sem os cancelados e sem Masterclass.</span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <NumeroQueAbreALista icone={Users} rotulo="Com escala pendente" valor={String(numeros["escala-pendente"])} unidade={eventos(numeros["escala-pendente"])} contexto="Escala liberada sem aprovação" href={abrir("escala-pendente")} escolhido={ver === "escala-pendente"} />
          <NumeroQueAbreALista icone={CircleAlert} rotulo="Com escala atrasada" valor={String(numeros["escala-atrasada"])} unidade={eventos(numeros["escala-atrasada"])} contexto="Envio ou aprovação fora do prazo" tom="perigo" href={abrir("escala-atrasada")} escolhido={ver === "escala-atrasada"} />
          <NumeroQueAbreALista icone={Plane} rotulo="Com logística pendente" valor={String(numeros["logistica-pendente"])} unidade={eventos(numeros["logistica-pendente"])} contexto="Voo ou hotel sem confirmação" tom="atencao" href={abrir("logistica-pendente")} escolhido={ver === "logistica-pendente"} />
          <NumeroQueAbreALista icone={CircleCheck} rotulo="Concluídos" valor={String(numeros.concluidos)} unidade={`de ${gestao.eventos}`} contexto="Todas as etapas com o check" tom="sucesso" href={abrir("concluidos")} escolhido={ver === "concluidos"} />
        </div>
        <p className="mt-3 text-[12.5px] text-[var(--ds-label-2)]">O mesmo evento pode aparecer em mais de um cartão (uma escala pendente e outra com logística aberta). Os cartões não se somam.</p>

        <div className="mt-5 border-t border-[var(--ds-separator)] pt-4">
          <p className="flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-[12px] font-bold tracking-[0.04em] text-[var(--ds-label-2)]">CUMPRIMENTO DOS PRAZOS EM {periodo.rotulo.toUpperCase()}</span>
            <span className="sem-caixa-alta text-[12.5px] text-[var(--ds-label-2)]">Pela data em que a etapa foi feita, não pela data do evento.</span>
          </p>
          <div className="mt-3 grid grid-cols-1 gap-5 md:grid-cols-3">
            <Medida
              rotulo="Envio no prazo"
              valor={textoDoPercentual(cumprimento.envios)}
              detalhe={parteDoPercentual(cumprimento.envios) ? `${parteDoPercentual(cumprimento.envios)} ${cumprimento.envios.noPrazo + cumprimento.envios.comAtraso === 1 ? "escala enviada" : "escalas enviadas"}` : "nenhuma escala enviada no período"}
              parte={cumprimento.envios.noPrazo}
              total={cumprimento.envios.noPrazo + cumprimento.envios.comAtraso}
            />
            <Medida
              rotulo="Aprovação no prazo"
              valor={textoDoPercentual(cumprimento.aprovacoes)}
              detalhe={parteDoPercentual(cumprimento.aprovacoes) ? `${parteDoPercentual(cumprimento.aprovacoes)} ${cumprimento.aprovacoes.noPrazo + cumprimento.aprovacoes.comAtraso === 1 ? "escala aprovada" : "escalas aprovadas"}` : "nenhuma escala aprovada no período"}
              parte={cumprimento.aprovacoes.noPrazo}
              total={cumprimento.aprovacoes.noPrazo + cumprimento.aprovacoes.comAtraso}
            />
            <Medida
              rotulo="Etapas feitas com atraso"
              valor={String(comAtraso)}
              detalhe={comAtraso === 0 ? "nenhuma no período" : `${plural(cumprimento.envios.comAtraso, "envio", "envios")} · ${plural(cumprimento.aprovacoes.comAtraso, "aprovação", "aprovações")} · ficam no histórico`}
            />
          </div>
        </div>
      </section>

      {ver && (
        <div className="mb-6">
          <CabecalhoDaLista id={ANCORA_DA_GESTAO} titulo={LISTA[ver].titulo} quantidade={gestao.lista.length} explicacao={LISTA[ver].explicacao} escolha={{ rotulo: LISTA[ver].titulo, limpar }} />
          {gestao.lista.length === 0 ? (
            <section className={CARTAO}>
              <EstadoVazio titulo="Nenhum evento neste número." />
            </section>
          ) : (
            <Tabela legenda={LISTA[ver].titulo} larguraMinima="min-w-[900px]">
              <CabecaDaTabela>
                <ColunaDaTabela>Evento</ColunaDaTabela>
                <ColunaDaTabela>Escalas</ColunaDaTabela>
                <ColunaDaTabela>Logística</ColunaDaTabela>
                <ColunaDaTabela>
                  <span className="sr-only">Ação</span>
                </ColunaDaTabela>
              </CabecaDaTabela>
              <tbody>
                {gestao.lista.map((evento) => (
                  <LinhaDaTabela key={evento.id}>
                    <CelulaDaTabela cabecalhoDaLinha>
                      <EventoNaCelula evento={evento} />
                    </CelulaDaTabela>
                    <CelulaDaTabela>
                      <ul className="grid gap-1.5">
                        {evento.trilhas.map((trilha) => (
                          <li key={trilha.tipo} className="flex flex-wrap items-center gap-1.5">
                            <span className="flex items-center gap-1 text-[12.5px] text-[var(--ds-label-2)]">
                              <IconeDaTrilha tipo={trilha.tipo} size={14} />
                              {trilha.tipo === "COM_VOO" ? "Escala de avião" : "Escala"}
                            </span>
                            <ChipDoEstado estado={trilha.estado} />
                            {trilha.pendencia && <ChipDoPrazoDaEtapa dias={trilha.pendencia.dias} situacao={trilha.pendencia.situacao} />}
                          </li>
                        ))}
                      </ul>
                    </CelulaDaTabela>
                    <CelulaDaTabela>
                      <span className="sem-caixa-alta text-[13px]">{logisticaDoEvento(evento)}</span>
                      {evento.pedidosAbertos > 0 && (
                        <span className="mt-1 block">
                          <Chip tom="atencao">{evento.pedidosAbertos === 1 ? "1 pedido com a agência" : `${evento.pedidosAbertos} pedidos com a agência`}</Chip>
                        </span>
                      )}
                    </CelulaDaTabela>
                    <CelulaDaTabela className="text-right">
                      <AcaoDaLinha href={`/eventos/${evento.id}/escala`} sobre={evento.codigo ?? evento.nome}>
                        Ver escala
                      </AcaoDaLinha>
                    </CelulaDaTabela>
                  </LinhaDaTabela>
                ))}
              </tbody>
            </Tabela>
          )}
        </div>
      )}
    </>
  );
}
