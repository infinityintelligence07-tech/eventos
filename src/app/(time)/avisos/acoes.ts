"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { executarAcao, type ResultadoAcao } from "@/app/(time)/_servidor/acao";
import { abrirAviso, marcarAvisosComoLidos } from "@/fluxos/avisos";

// O sino e a página de avisos (docs/08 §4.7). Marcar como lido não entra no histórico: não é ação de negócio.

const abrirAvisoSchema = z.object({ avisoId: z.uuid() });
const semCamposSchema = z.object({});

/** Abrir um aviso: fica lido e a pessoa vai para a tela onde se resolve. */
export async function abrirAvisoAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, abrirAvisoSchema, "avisos.ler", async (dados, ator) => {
    const destino = await abrirAviso(ator, ator, { avisoId: dados.avisoId, agora: new Date() });
    revalidatePath("/", "layout");
    redirect(destino ?? "/avisos");
  });
}

export async function marcarTodosComoLidosAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, semCamposSchema, "avisos.ler", async (_dados, ator) => {
    const quantos = await marcarAvisosComoLidos(ator, ator, { agora: new Date() });
    revalidatePath("/", "layout");
    return quantos === 0 ? "Nenhum aviso para marcar." : quantos === 1 ? "1 aviso marcado como lido." : `${quantos} avisos marcados como lidos.`;
  });
}
