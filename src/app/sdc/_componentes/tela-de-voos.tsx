import { Plane } from "lucide-react";

import { Cartao } from "@/app/(time)/_componentes/ui/cartao";
import { TITULO_DE_SECAO } from "@/app/(time)/_componentes/ui/classes";
import { EstadoVazio } from "@/app/(time)/_componentes/ui/estados";
import { dataCurta, dinheiro, hora } from "@/app/(time)/_componentes/ui/formatos";
import { paraCampoDeDataEHora, paraCampoDeDinheiro } from "@/app/(time)/logistica/_componentes/situacoes";
import { carregarVoosDaSdc } from "@/fluxos/sdc";
import { AtalhosDoRecorte } from "@/app/(time)/logistica/_componentes/recorte";
import {
  aeroportosDoTrecho,
  cidadesDoTrecho,
  COMPANHIAS_DA_SDC,
  companhiaNoFormulario,
  dataEmSaoPaulo,
  OUTRA_COMPANHIA,
  recorteDaLogistica,
  rotuloDaPreferencia,
  rotuloDoMes,
  rotuloDoTrajeto,
  trajetoDosTrechos,
  type TrechoParaASdc,
} from "@/modules/logistica";

import { AvisoDeRevisaoParaASdc, enderecoDaSdc, FiltroDaSdc, Linha, ondeE, SituacaoDoPedidoParaASdc, situacaoDoFiltroDaSdc, TituloDoEvento, TotaisDaSdc } from "./comuns";
import { AndamentoInformado, BotoesDoAndamento } from "./andamento";
import { BotaoRegistrarCompraDeVoo } from "./formularios";
import { informarAndamentoAcao, registrarCompraDeVooAcao } from "../acoes";


/** Companhias da planilha do time e "Outra" (abre um campo para escrever o nome). */
const COMPANHIAS = [...COMPANHIAS_DA_SDC.map((nome) => ({ valor: nome, rotulo: nome })), { valor: OUTRA_COMPANHIA, rotulo: "Outra" }];

const sentido = (trecho: TrechoParaASdc) => (trecho.sentido === "IDA" ? "Ida" : "Volta");

/**
 * O que o time pediu: de que cidade para que cidade, a data e a preferência de horário. O aeroporto quem escolhe é a
 * SDC. Pedido antigo (anterior à mudança) não tem cidade: aparece com os aeroportos que o time informou.
 */
function pedido(trecho: TrechoParaASdc): string {
  return `${cidadesDoTrecho(trecho) ?? aeroportosDoTrecho(trecho) ?? "—"} em ${dataCurta(trecho.dataDesejada)}${trecho.preferenciaHorario ? ` (${rotuloDaPreferencia(trecho.preferenciaHorario)})` : ""}`;
}

/** O que a SDC comprou, quando já registrou (com os aeroportos que ela informou, se o pedido veio por cidade). */
function compra(trecho: TrechoParaASdc): string | null {
  if (!trecho.companhia) return null;
  const horario = trecho.partidaEm && trecho.chegadaEm ? ` · ${dataCurta(trecho.partidaEm)} ${hora(trecho.partidaEm)}–${hora(trecho.chegadaEm)}` : "";
  const aeroportos = cidadesDoTrecho(trecho) ? aeroportosDoTrecho(trecho) : null;
  return `${[trecho.companhia, trecho.numeroVoo].filter(Boolean).join(" ")}${aeroportos ? ` · ${aeroportos}` : ""}${horario}${trecho.localizador ? ` · reserva ${trecho.localizador}` : ""}`;
}

export type PropsDaTelaDaAgencia = {
  busca: Record<string, string | string[] | undefined>;
  /** Endereço desta tela: a agência usa /sdc/…; o time, a visão dele (só leitura). */
  base: string;
  /** Sem os botões de registrar compra e de andamento: quem olha é o time, pela visão da agência. */
  somenteLeitura?: boolean;
};

/** Voos pedidos pelo time, como na planilha: por mês e evento. A SDC registra a compra e o valor de cada um. */
export async function TelaDeVoosDaAgencia({ busca, base, somenteLeitura = false }: PropsDaTelaDaAgencia) {
  const situacao = situacaoDoFiltroDaSdc(busca.situacao);
  const agora = new Date();
  const hoje = dataEmSaoPaulo(agora);
  const dados = await carregarVoosDaSdc({ situacao, recorte: recorteDaLogistica(typeof busca.recorte === "string" ? busca.recorte : undefined) }, agora);
  const masterclass = dados.recorte === "MASTERCLASS";

  return (
    <>
      <h1 className="mb-1 text-[22px] font-semibold tracking-[-0.01em]">Voos</h1>
      <p className="mb-4 text-[14px] text-[var(--ds-label-2)]">Passagens pedidas pelo time de eventos. Registre a compra e o valor de cada pedido; o time confere e aprova o pagamento.</p>
      {/* Eventos | Masterclass, como as abas da planilha. */}
      <AtalhosDoRecorte recorte={dados.recorte} quantidades={dados.pedidosPorRecorte} href={(recorte) => enderecoDaSdc(base, recorte)} />
      <TotaisDaSdc totais={dados.totais} />
      <FiltroDaSdc base={base} recorte={dados.recorte} atual={situacao} contagens={dados.contagens} />

      {dados.total === 0 ? (
        <Cartao espacamento="nenhum">
          <EstadoVazio icone={<Plane size={32} aria-hidden />} titulo={situacao ? "Nenhum pedido de voo com esse filtro." : masterclass ? "Nenhum pedido de voo de Masterclass por enquanto." : "Nenhum pedido de voo por enquanto."} nivel="h2">
            Os pedidos aparecem aqui assim que o time de eventos registra.
          </EstadoVazio>
        </Cartao>
      ) : (
        dados.grupos.map((mes) => (
          <section key={mes.mes} aria-label={rotuloDoMes(mes.mes)} className="mb-6">
            <h2 className={`${TITULO_DE_SECAO} mb-3`}>{rotuloDoMes(mes.mes)}</h2>
            {mes.eventos.map(({ evento, linhas }) => (
              <div key={evento.chave} className="mb-5">
                <TituloDoEvento evento={evento} />
                <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {linhas.map((voo) => {
                    const trajeto = trajetoDosTrechos(voo.trechos.map((trecho) => trecho.sentido));
                    return (
                      <li key={voo.referencia}>
                        <Cartao
                          titulo={voo.passageiro}
                          explicacao={
                            <>
                              <span className="[font-family:var(--ds-font-mono)]">{voo.referencia}</span>
                              {trajeto ? ` · ${rotuloDoTrajeto(trajeto)}` : ""} · pedido em {dataCurta(voo.dataSolicitacao)}
                            </>
                          }
                          acoes={
                            !somenteLeitura && voo.podeRegistrar && (
                              <>
                              {/* Enquanto não compra, a agência diz se está cuidando do pedido ou se travou. */}
                              {voo.paraASdc === "A_COMPRAR" && <BotoesDoAndamento acao={informarAndamentoAcao} referencia={voo.referencia} quem={voo.passageiro} andamento={voo.andamento} />}
                              <BotaoRegistrarCompraDeVoo
                                acao={registrarCompraDeVooAcao}
                                referencia={voo.referencia}
                                passageiro={voo.passageiro}
                                corrigindo={voo.paraASdc === "AGUARDANDO_APROVACAO"}
                                valor={paraCampoDeDinheiro(voo.paraASdc === "AGUARDANDO_APROVACAO" ? voo.valorCentavos : null)}
                                observacao={voo.observacaoSdc ?? ""}
                                formaPagamento={voo.formaPagamento ?? "Faturado SDC"}
                                datas={{ dataCompra: voo.dataCompra ?? hoje, dataSolicitacao: voo.dataSolicitacao, hoje }}
                                companhias={COMPANHIAS}
                                trechos={voo.trechos.map((trecho) => ({
                                  sentido: trecho.sentido,
                                  rotulo: `${sentido(trecho)}: ${pedido(trecho)}`,
                                  partidaSugerida: `${trecho.dataDesejada}T08:00`,
                                  companhia: companhiaNoFormulario(trecho.companhia).opcao,
                                  outraCompanhia: companhiaNoFormulario(trecho.companhia).outra,
                                  numeroVoo: trecho.numeroVoo ?? "",
                                  localizador: trecho.localizador ?? "",
                                  partidaEm: paraCampoDeDataEHora(trecho.partidaEm),
                                  chegadaEm: paraCampoDeDataEHora(trecho.chegadaEm),
                                  origemIata: trecho.origemIata ?? "",
                                  destinoIata: trecho.destinoIata ?? "",
                                }))}
                              />
                              </>
                            )
                          }
                        >
                          {voo.paraASdc !== "CANCELADO" && <AvisoDeRevisaoParaASdc motivo={voo.revisarMotivo} detalhe={voo.revisarDetalhe} comprado={voo.paraASdc !== "A_COMPRAR"} />}
                          <div className="mb-3 flex flex-wrap items-start gap-2">
                            <SituacaoDoPedidoParaASdc situacao={voo.paraASdc} aprovadoEm={voo.aprovadoEm} />
                            {voo.paraASdc === "A_COMPRAR" && <AndamentoInformado andamento={voo.andamento} motivo={voo.andamentoMotivo} />}
                          </div>
                          <dl className="grid grid-cols-[92px_1fr] gap-x-3 gap-y-1 text-[14px]">
                            {/* Masterclass em turnê: a ida é para a primeira palestra (o título acima) e a volta sai da última. */}
                            {voo.eventoDaVolta && (
                              <Linha rotulo="Turnê">
                                Volta da última palestra: {dataCurta(voo.eventoDaVolta.dataInicio)} · {ondeE(voo.eventoDaVolta) || (voo.eventoDaVolta.codigo ?? voo.eventoDaVolta.nome)}
                              </Linha>
                            )}
                            {voo.trechos.map((trecho) => (
                              <Linha key={trecho.sentido} rotulo={sentido(trecho)}>
                                {pedido(trecho)}
                                {voo.paraASdc !== "A_COMPRAR" && compra(trecho) && <span className="block text-[13px] text-[var(--ds-label-2)]">Comprado: {compra(trecho)}</span>}
                              </Linha>
                            ))}
                            {voo.observacaoTime && <Linha rotulo="Do time">{voo.observacaoTime}</Linha>}
                            {voo.dataCompra && voo.valorCentavos !== null && (
                              <Linha rotulo="Valor">
                                <span className="tabular-nums">{dinheiro(voo.valorCentavos)}</span>
                                {voo.formaPagamento ? ` · ${voo.formaPagamento}` : ""} · comprado em {dataCurta(voo.dataCompra)}
                              </Linha>
                            )}
                            {voo.observacaoSdc && <Linha rotulo="Sua obs.">{voo.observacaoSdc}</Linha>}
                          </dl>
                          {voo.situacao === "ALTERADO" && <p className="mt-3 text-[13px] text-[var(--ds-orange-deep)]">O time alterou este pedido depois da compra. Confira o trecho e registre a compra de novo.</p>}
                        </Cartao>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        ))
      )}
    </>
  );
}
