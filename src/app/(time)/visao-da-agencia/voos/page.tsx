import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";
import { TelaDeVoosDaAgencia } from "@/app/sdc/_componentes/tela-de-voos";
import { veAVisaoDaAgencia } from "@/core/autorizacao/visao-da-agencia";

import { MolduraDaVisaoDaAgencia } from "../_componentes/moldura-da-visao";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Voos · Visão da agência" };

/** A tela de Voos da agência (/sdc/voos), só leitura, para quem está na lista de core/autorizacao/visao-da-agencia.ts. */
export default async function PaginaDaVisaoDaAgencia({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ator = await exigirAtor();
  if (!veAVisaoDaAgencia(ator)) notFound();
  return (
    <MolduraDaVisaoDaAgencia tela="Voos">
      <TelaDeVoosDaAgencia busca={await searchParams} base="/visao-da-agencia/voos" somenteLeitura />
    </MolduraDaVisaoDaAgencia>
  );
}
