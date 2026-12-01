"use server";

import { revalidatePath } from "next/cache";

import * as fluxo from "@/fluxos/escalas";
import { removerVooPrevisto as removerVooPrevistoDaPessoa, salvarVooPrevisto as salvarVooPrevistoDaPessoa } from "@/fluxos/logistica";
import { removerVooPrevistoSchema, salvarVooPrevistoSchema } from "@/modules/logistica";
import {
  adicionarVagaManualSchema,
  alterarVagasSchema,
  aprovarEscalaSchema,
  aprovarTrilhaSchema,
  atualizarConvocacaoSchema,
  confirmarVagasSchema,
  definirVagaDigitadaSchema,
  devolverEscalaSchema,
  devolverTrilhaSchema,
  enviarParaAprovacaoSchema,
  enviarTrilhaSchema,
  mudancaDaConvocacao,
  porNaVagaSchema,
  reabrirEscalaSchema,
  reabrirTrilhaSchema,
  removerVagaManualSchema,
  tirarDaVagaSchema,
} from "@/modules/escala";

import { type Ator, executarAcao, type ResultadoAcao } from "../../../_servidor/acao";

// Montar escala (docs/07 §6.2). Toda action: Zod → usuário atual → fluxo → revalidatePath.

/** O voo já pedido não é cancelado sozinho: fica marcado "Revisar" (docs/07 §4.14), e a mensagem diz onde resolver. */
function avisoDaRevisao(referencias: string[]): string {
  if (referencias.length === 0) return "";
  return referencias.length === 1 ? ` O pedido de voo ${referencias[0]} ficou para revisar em Voos.` : ` Os pedidos de voo ${referencias.join(", ")} ficaram para revisar em Voos.`;
}

function atualizarTelas(eventoId: string) {
  revalidatePath(`/eventos/${eventoId}`, "layout");
  // Sair da escala ou deixar de ir de avião pode marcar um pedido para revisar.
  revalidatePath("/logistica", "layout");
  revalidatePath("/escalas");
  revalidatePath("/escalas/aprovacao");
  revalidatePath("/calendario");
  revalidatePath("/inicio");
}

const quem = (ator: Ator) => ({ ator, agora: new Date() });

export async function confirmarVagas(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, confirmarVagasSchema, "escala.montar", async (dados, ator) => {
    const { confirmadas } = await fluxo.confirmarVagas(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return confirmadas === 1 ? "Número de vagas confirmado." : `${confirmadas} funções confirmadas.`;
  });
}

export async function alterarVagas(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, alterarVagasSchema, "escala.montar", async (dados, ator) => {
    await fluxo.alterarVagas(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return "Número de vagas alterado. Confirme de novo antes de enviar.";
  });
}

export async function definirVagaDigitada(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, definirVagaDigitadaSchema, "escala.montar", async (dados, ator) => {
    await fluxo.definirVagaDigitada(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return "Número de vagas definido e confirmado.";
  });
}

export async function adicionarVagaManual(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, adicionarVagaManualSchema, "escala.montar", async (dados, ator) => {
    const { nomeDaFuncao } = await fluxo.adicionarVagaManual(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return `${nomeDaFuncao} adicionada à escala.`;
  });
}

export async function removerVagaManual(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, removerVagaManualSchema, "escala.montar", async (dados, ator) => {
    const { nomeDaFuncao } = await fluxo.removerVagaManual(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return `${nomeDaFuncao} removida da escala.`;
  });
}

export async function porNaVaga(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, porNaVagaSchema, "escala.montar", async (dados, ator) => {
    const { nome, nomeDaFuncao } = await fluxo.porNaVaga(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return dados.deAviao ? `${nome} adicionada em ${nomeDaFuncao}, na trilha com voo.` : `${nome} adicionada em ${nomeDaFuncao}.`;
  });
}

export async function tirarDaVaga(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, tirarDaVagaSchema, "escala.montar", async (dados, ator) => {
    const { nome, jaAvisada, mantidaNoQuarto, pedidosParaRevisar } = await fluxo.tirarDaVaga(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    const quarto = mantidaNoQuarto ? " Ela continua no quarto: tire em Hospedagem se não for mais dormir no hotel." : "";
    return `${jaAvisada ? `${nome} saiu da escala. Avise a pessoa.` : `${nome} saiu da escala.`}${quarto}${avisoDaRevisao(pedidosParaRevisar)}`;
  });
}

export async function atualizarConvocacao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, atualizarConvocacaoSchema, "escala.montar", async (dados, ator) => {
    const mudanca = mudancaDaConvocacao(dados);
    const { pedidosParaRevisar } = await fluxo.atualizarConvocacao({ eventoId: dados.eventoId, convocacaoId: dados.convocacaoId, mudanca }, quem(ator));
    atualizarTelas(dados.eventoId);
    switch (mudanca.campo) {
      case "deslocamento":
        return `Deslocamento salvo.${avisoDaRevisao(pedidosParaRevisar)}`;
      case "montagem":
        return mudanca.montagem ? "Marcada para a montagem." : "Tirada da montagem.";
      case "hotel":
        return mudanca.precisaHotel ? "Marcada para hotel." : "Tirada do hotel.";
      default: {
        const desconhecida: never = mudanca;
        throw new Error(`mudança desconhecida: ${String(desconhecida)}`);
      }
    }
  });
}

export async function enviarParaAprovacao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, enviarParaAprovacaoSchema, "escala.montar", async (dados, ator) => {
    const { semAprovacao } = await fluxo.enviarParaAprovacao(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return semAprovacao ? "Escala concluída. Masterclass não passa por aprovação: já dá para comunicar." : "Escala enviada para aprovação.";
  });
}

export async function aprovarEscala(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, aprovarEscalaSchema, "escala.aprovar", async (dados, ator) => {
    const { codigo } = await fluxo.aprovarEscala(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return `Escala ${codigo ?? "do evento"} aprovada.`;
  });
}

export async function devolverEscala(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, devolverEscalaSchema, "escala.aprovar", async (dados, ator) => {
    const { codigo } = await fluxo.devolverEscala(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return `Escala ${codigo ?? "do evento"} não aprovada. Quem montou já pode ajustar.`;
  });
}

export async function reabrirEscala(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, reabrirEscalaSchema, "escala.reabrir", async (dados, ator) => {
    await fluxo.reabrirEscala(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return "Escala reaberta. Depois das mudanças, envie para aprovação de novo.";
  });
}

// Por trilha (docs/07 §4.10): cada trilha é enviada, aprovada, não aprovada e reaberta sozinha.

const NOME_DA_TRILHA = { COM_VOO: "com voo", SEM_VOO: "sem voo" } as const;

export async function enviarTrilha(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, enviarTrilhaSchema, "escala.montar", async (dados, ator) => {
    await fluxo.enviarTrilha(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return `Trilha ${NOME_DA_TRILHA[dados.tipo]} enviada para aprovação.`;
  });
}

export async function aprovarTrilha(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, aprovarTrilhaSchema, "escala.aprovar", async (dados, ator) => {
    const { codigo, voos } = await fluxo.aprovarTrilha(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    // A aprovação da trilha com voo manda para a agência o voo previsto de quem ainda não tinha pedido.
    revalidatePath("/logistica", "layout");
    revalidatePath("/sdc", "layout");
    const paraAAgencia = voos.pedidos.length === 0 ? "" : voos.pedidos.length === 1 ? " 1 pedido de voo foi para a agência." : ` ${voos.pedidos.length} pedidos de voo foram para a agência.`;
    return `Trilha ${NOME_DA_TRILHA[dados.tipo]} de ${codigo ?? "evento"} aprovada.${paraAAgencia}`;
  });
}

export async function devolverTrilha(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, devolverTrilhaSchema, "escala.aprovar", async (dados, ator) => {
    const { codigo } = await fluxo.devolverTrilha(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return `Trilha ${NOME_DA_TRILHA[dados.tipo]} de ${codigo ?? "evento"} não aprovada. Quem montou já pode ajustar.`;
  });
}

export async function reabrirTrilha(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, reabrirTrilhaSchema, "escala.reabrir", async (dados, ator) => {
    await fluxo.reabrirTrilha(dados, quem(ator));
    atualizarTelas(dados.eventoId);
    return `Trilha ${NOME_DA_TRILHA[dados.tipo]} reaberta. Depois das mudanças, envie para aprovação de novo.`;
  });
}

// Voo de quem vai de avião (docs/07 §4.11): quem monta preenche antes de enviar a trilha com voo; a agência só recebe
// depois que a líder aprova.

export async function salvarVooPrevisto(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, salvarVooPrevistoSchema, "escala.montar", async (dados, ator) => {
    const { nome } = await salvarVooPrevistoDaPessoa(dados, ator, new Date());
    atualizarTelas(dados.eventoId);
    return `Voo de ${nome} salvo. Vai para a agência quando a líder aprovar a trilha.`;
  });
}

export async function removerVooPrevisto(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, removerVooPrevistoSchema, "escala.montar", async (dados, ator) => {
    await removerVooPrevistoDaPessoa(dados, ator, new Date());
    atualizarTelas(dados.eventoId);
    return "Voo previsto removido.";
  });
}
