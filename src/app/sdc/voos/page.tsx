import type { Metadata } from "next";

import { TelaDeVoosDaAgencia } from "../_componentes/tela-de-voos";
import { exigirAtorSdc } from "../_servidor/ator-sdc";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Voos" };

/** A tela é a mesma que o time vê em modo de leitura (_componentes/tela-de-voos.tsx). */
export default async function PaginaVoosDaSdc({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigirAtorSdc();
  return <TelaDeVoosDaAgencia busca={await searchParams} base="/sdc/voos" />;
}
