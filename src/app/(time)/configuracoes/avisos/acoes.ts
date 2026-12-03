"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { executarAcao, type ResultadoAcao } from "@/app/(time)/_servidor/acao";
import { definirAviso } from "@/fluxos/avisos";

const definirAvisoSchema = z.object({ tipo: z.string().min(3).max(40), ligado: z.stringbool() });

/** A líder liga ou desliga um tipo de aviso (docs/08 §12.x). Vale para os avisos dali em diante. */
export async function definirAvisoAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, definirAvisoSchema, "config.avisos", async (dados, ator) => {
    const aviso = await definirAviso(dados, ator, new Date());
    revalidatePath("/configuracoes/avisos");
    return aviso.ligado ? `Aviso “${aviso.nome}” ligado.` : `Aviso “${aviso.nome}” desligado. Os que já saíram continuam no sino.`;
  });
}
