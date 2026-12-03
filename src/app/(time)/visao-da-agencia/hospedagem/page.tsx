import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";
import { TelaDeHospedagemDaAgencia } from "@/app/sdc/_componentes/tela-de-hospedagem";
import { veAVisaoDaAgencia } from "@/core/autorizacao/visao-da-agencia";

import { MolduraDaVisaoDaAgencia } from "../_componentes/moldura-da-visao";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Hospedagem · Visão da agência" };

/** A tela de Hospedagem da agência (/sdc/hospedagem), só leitura, para quem está na lista de core/autorizacao/visao-da-agencia.ts. */
export default async function PaginaDaVisaoDaAgencia({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ator = await exigirAtor();
  if (!veAVisaoDaAgencia(ator)) notFound();
  return (
    <MolduraDaVisaoDaAgencia tela="Hospedagem">
      <TelaDeHospedagemDaAgencia busca={await searchParams} base="/visao-da-agencia/hospedagem" somenteLeitura />
    </MolduraDaVisaoDaAgencia>
  );
}
