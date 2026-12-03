import type { Metadata } from "next";

import { TelaDeHospedagemDaAgencia } from "../_componentes/tela-de-hospedagem";
import { exigirAtorSdc } from "../_servidor/ator-sdc";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Hospedagem" };

/** A tela é a mesma que o time vê em modo de leitura (_componentes/tela-de-hospedagem.tsx). */
export default async function PaginaHospedagemDaSdc({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAtorSdc();
  return <TelaDeHospedagemDaAgencia busca={await searchParams} base="/sdc/hospedagem" />;
}
