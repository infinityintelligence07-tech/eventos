"use server";

import { revalidatePath } from "next/cache";

import { RegraDeNegocioError } from "@/fluxos/_base";
import { salvarDadosDoEvento as salvarNoFluxo } from "@/fluxos/eventos";
import { mensagemDeOrigemProibida, salvarDadosDoEventoSchema } from "@/modules/eventos";

import { executarAcao, type ResultadoAcao } from "../../_servidor/acao";

export async function salvarDadosDoEvento(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, salvarDadosDoEventoSchema, "evento.editar", async (dados, ator) => {
    const recusa = mensagemDeOrigemProibida(form.get("publicoOrigem"));
    if (recusa) throw new RegraDeNegocioError(recusa);
    await salvarNoFluxo(dados, ator, new Date());
    revalidatePath(`/eventos/${dados.eventoId}`, "layout");
    revalidatePath("/calendario");
    revalidatePath("/escalas");
  });
}
