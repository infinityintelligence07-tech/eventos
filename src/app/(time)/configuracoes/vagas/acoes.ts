"use server";

import { revalidatePath } from "next/cache";

import { pode } from "@/core/autorizacao";
import { logger } from "@/core/logging";
import { recalcularVagasDoTipo as recalcularNoFluxo, salvarFuncoesHabilitadas as salvarFuncoesNoFluxo, salvarRegraDeVagas as salvarNoFluxo } from "@/fluxos/escalas";
import { recalcularVagasDoTipoSchema, salvarFuncoesHabilitadasSchema, salvarRegraDeVagasSchema } from "@/modules/escala";

import { executarAcao, type ResultadoAcao } from "../../_servidor/acao";
import { dadosDoFormulario } from "../../_servidor/formulario";
import { obterAtor } from "../../_servidor/usuario-atual";

/** O schema da lista corta aqui. Acima disso a validação recusa e a trilha do banco não roda. */
const TETO_DE_CODIGOS_DO_FORMULARIO = 400;

const RAZAO_ACIMA_DO_TETO_DO_FORMULARIO = "ACIMA_DO_TETO_DO_FORMULARIO";

function recebidosNoFormulario(form: FormData): number {
  try {
    const codigos = dadosDoFormulario(form).codigos;
    if (Array.isArray(codigos)) return codigos.length;
    return typeof codigos === "string" ? 1 : 0;
  } catch {
    return 0;
  }
}

export async function salvarRegraDeVagas(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, salvarRegraDeVagasSchema, "config.regras_vagas", async (dados, ator) => {
    const { nome } = await salvarNoFluxo(dados, { ator, agora: new Date() });
    revalidatePath("/configuracoes/vagas");
    return `Regra de vagas de ${nome} salva. Use "Recalcular vagas" para aplicar aos eventos em montagem.`;
  });
}

export async function salvarFuncoesHabilitadas(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  const ator = await obterAtor();
  if (ator && pode(ator, "config.regras_vagas")) {
    const recebidos = recebidosNoFormulario(form);
    if (recebidos > TETO_DE_CODIGOS_DO_FORMULARIO) {
      logger.warn(
        { componente: "funcoes-habilitadas", usuarioId: ator.usuarioId, recebidos, razao: RAZAO_ACIMA_DO_TETO_DO_FORMULARIO },
        "lista de funções acima do teto do formulário",
      );
    }
  }
  return executarAcao(form, salvarFuncoesHabilitadasSchema, "config.regras_vagas", async (dados, atorDaAcao) => {
    const { nome } = await salvarFuncoesNoFluxo(dados, { ator: atorDaAcao, agora: new Date() });
    revalidatePath("/configuracoes/vagas");
    revalidatePath("/eventos", "layout");
    return `Funções de ${nome} atualizadas. Use Recalcular vagas para aplicar aos eventos em montagem.`;
  });
}

export async function recalcularVagasDoTipo(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, recalcularVagasDoTipoSchema, "config.regras_vagas", async (dados, ator) => {
    const { eventos, alterados } = await recalcularNoFluxo(dados, { ator, agora: new Date() });
    revalidatePath("/configuracoes/vagas");
    revalidatePath("/escalas");
    revalidatePath("/calendario");
    revalidatePath("/eventos", "layout");
    if (eventos === 0) return "Nenhum evento deste tipo em montagem para recalcular.";
    return `${eventos} ${eventos === 1 ? "evento conferido" : "eventos conferidos"}; ${alterados} com vagas alteradas. Números confirmados não mudaram.`;
  });
}
