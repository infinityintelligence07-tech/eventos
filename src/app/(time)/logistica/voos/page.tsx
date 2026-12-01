import type { Metadata } from "next";
import { z } from "zod";

import { situacaoDaEscrita } from "@/fluxos/_base";
import { carregarPedido, carregarPedidosParaRevisar, carregarVoos } from "@/fluxos/logistica";
import { recorteDaLogistica } from "@/modules/logistica";

import { CabecalhoDeVoos } from "../_componentes/cabecalho-da-logistica";
import { PedidosParaRevisar } from "../_componentes/pedidos-para-revisar";
import { parametro } from "../_componentes/situacoes";
import { type ParametrosDeVoos, SecaoDeVoos, situacaoDoFiltro } from "../_componentes/secao-de-voos";
import { exigirAtor, permissoesDoAtor } from "@/app/(time)/_servidor/usuario-atual";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Voos" };

type Busca = Record<string, string | string[] | undefined>;

export default async function PaginaVoos({ searchParams }: { searchParams: Promise<Busca> }) {
  await exigirAtor();
  const busca = await searchParams;
  const eventoId = z.uuid().safeParse(parametro(busca.evento)).data;
  const parametros: ParametrosDeVoos = {
    evento: eventoId,
    situacao: situacaoDoFiltro(parametro(busca.situacao)),
    ref: parametro(busca.ref),
    modo: parametro(busca.modo),
    novo: parametro(busca.novo),
    pessoa: z.uuid().safeParse(parametro(busca.pessoa)).data,
    registrado: parametro(busca.registrado),
    hotel: parametro(busca.hotel),
    recorte: recorteDaLogistica(parametro(busca.recorte)) === "MASTERCLASS" ? "masterclass" : undefined,
  };
  const agora = new Date();
  const [dados, pedido, escrita, revisar, permissoes] = await Promise.all([
    carregarVoos({ eventoId, situacao: situacaoDoFiltro(parametros.situacao), recorte: recorteDaLogistica(parametros.recorte) }, agora),
    parametros.ref ? carregarPedido(parametros.ref) : null,
    situacaoDaEscrita(),
    carregarPedidosParaRevisar({ eventoId }),
    permissoesDoAtor("logistica.gerir"),
  ]);
  return (
    <>
      <CabecalhoDeVoos />
      <PedidosParaRevisar pedidos={revisar.filter((item) => item.tipo === "VOO")} podeManter={escrita.liberada && permissoes["logistica.gerir"]} />
      <SecaoDeVoos dados={dados} pedido={pedido} base="/logistica/voos" parametros={parametros} escrita={escrita.liberada} comSeletorDeEvento />
    </>
  );
}
