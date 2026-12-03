import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { situacaoDaEscrita } from "@/fluxos/_base";
import { carregarTrilhasDoEvento } from "@/fluxos/escalas";
import { carregarHospedagem, carregarPedido, carregarVoos } from "@/fluxos/logistica";

import { SecaoDeHospedagem } from "../../../logistica/_componentes/secao-de-hospedagem";
import { type ParametrosDeVoos, SecaoDeVoos, situacaoDoFiltro } from "../../../logistica/_componentes/secao-de-voos";
import { parametro } from "../../../logistica/_componentes/situacoes";
import { etapasNaTela } from "../_etapas/carregar";
import { BarraDaEtapa, CabecalhoDaEtapa, ConferenciaDaEtapa, etapaDa, EtapaTravada } from "../_etapas/etapa";
import { etapaDaUrl, hrefDaEtapa, SLUG_DA_ETAPA } from "../_etapas/rotas";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Logística" };

type Props = { params: Promise<{ eventoId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** As mesmas seções da Logística, filtradas por este evento, uma abaixo da outra. */
export default async function PaginaLogisticaDoEvento({ params, searchParams }: Props) {
  await exigirAtor();
  const eventoId = z.uuid().safeParse((await params).eventoId).data;
  if (!eventoId) notFound();
  const busca = await searchParams;
  const agora = new Date();
  // A trilha em etapas (docs/08 §5.1): esta tela serve Voos e Logística. Masterclass não tem trilha e mostra as duas.
  const pedidaNaUrl = etapaDaUrl("logistica", parametro(busca.etapa));
  // Sem etapa na URL (ou Voos num evento sem avião): Voos enquanto ela está aberta, senão Logística.
  const irParaAEtapa = (aTrilha: NonNullable<Awaited<ReturnType<typeof etapasNaTela>>>): never => {
    const voosAbertos = etapaDa(aTrilha, "VOOS")?.estado === "ABERTA";
    const outros = new URLSearchParams(Object.entries(busca).flatMap(([nome, valor]) => (nome !== "etapa" && typeof valor === "string" ? [[nome, valor]] : [])));
    const base = hrefDaEtapa(eventoId, voosAbertos ? "VOOS" : "LOGISTICA");
    redirect(outros.size > 0 ? `${base}&${outros.toString()}` : base);
  };
  if (!pedidaNaUrl) {
    // É por aqui que chegam os links sem etapa, e a tela seria montada duas vezes (uma só para redirecionar). A
    // decisão sai antes de ler voos e hotel: a trilha é a mesma que o layout já lê.
    const aTrilha = (await carregarTrilhasDoEvento(eventoId, agora))?.trilhas.length ? await etapasNaTela(eventoId) : null;
    if (aTrilha) irParaAEtapa(aTrilha);
  }
  const situacao = situacaoDoFiltro(parametro(busca.situacao));
  const ref = parametro(busca.ref);
  // As leituras da tela não dependem da trilha: vão junto com ela, e não depois (o servidor fica longe do banco).
  const [etapas, voos, pedido, hospedagem, escrita] = await Promise.all([
    etapasNaTela(eventoId),
    carregarVoos({ eventoId, situacao: situacaoDoFiltro(situacao) }, agora),
    ref ? carregarPedido(ref) : null,
    carregarHospedagem(eventoId, agora),
    situacaoDaEscrita(),
  ]);
  const pedida = etapas ? pedidaNaUrl : null;
  const etapa = pedida && etapas && etapaDa(etapas, pedida) ? pedida : null;
  if (etapas && !etapa) irParaAEtapa(etapas);
  const parametros: ParametrosDeVoos = {
    etapa: etapa ? SLUG_DA_ETAPA[etapa] : undefined,
    situacao,
    ref,
    modo: parametro(busca.modo),
    novo: parametro(busca.novo),
    pessoa: z.uuid().safeParse(parametro(busca.pessoa)).data,
    registrado: parametro(busca.registrado),
    hotel: parametro(busca.hotel),
  };
  // Sem avião na trilha, a Logística mostra também a seção de voos (alguém pode ir de avião por fora da escala).
  const mostraVoos = !etapa || etapa === "VOOS" || !etapas?.comAviao;
  const mostraHotel = !etapa || etapa === "LOGISTICA";
  return (
    <>
      {etapas && etapa && (
        <>
          <CabecalhoDaEtapa etapas={etapas} chave={etapa} />
          <EtapaTravada
            etapas={etapas}
            chave={etapa}
            eventoId={eventoId}
            adiantar={
              etapa === "VOOS" ? (
                <>Dá para adiantar: o pedido de voo continua liberado antes da etapa, aqui embaixo ou em <Link href={`/logistica/voos?evento=${eventoId}`} className="font-medium text-[var(--ds-tint-text)] hover:underline">Voos</Link>.</>
              ) : (
                <>Dá para adiantar: o hotel continua liberado antes da etapa, aqui embaixo ou em <Link href={`/logistica/hospedagem?evento=${eventoId}`} className="font-medium text-[var(--ds-tint-text)] hover:underline">Hospedagem</Link>.</>
              )
            }
          />
          <ConferenciaDaEtapa etapas={etapas} chave={etapa} />
        </>
      )}
      {mostraVoos && <SecaoDeVoos dados={voos} pedido={pedido} base={`/eventos/${eventoId}/logistica`} parametros={parametros} escrita={escrita.liberada} comSeletorDeEvento={false} />}
      {mostraHotel && <SecaoDeHospedagem dados={hospedagem} escrita={escrita.liberada} comSeletorDeEvento={false} />}
      {etapas && etapa && <BarraDaEtapa etapas={etapas} chave={etapa} eventoId={eventoId} />}
    </>
  );
}
