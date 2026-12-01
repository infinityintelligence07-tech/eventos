"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import type { ResultadoAcao } from "@/app/(time)/_servidor/formulario";
import { abrirAvisoDaSdc, informarAndamento, marcarAvisosDaSdcComoLidos, registrarCompraDeVoo, registrarReservaDeHospedagem } from "@/fluxos/sdc";
import { informarAndamentoPelaSdcSchema, registrarCompraDeVooPelaSdcSchema, registrarReservaPelaSdcSchema } from "@/modules/logistica";

import { executarAcaoDaSdc } from "./_servidor/acao";

// As únicas escritas da SDC: registrar (ou corrigir) a compra de um pedido que já existe e dizer como está com ele
// enquanto não compra (cuidando ou com impedimento). Nada de criar, alterar ou cancelar pedido, nem mexer em quartos.

/** A compra aparece para a SDC e para o time (Voos, Hospedagem, aba do evento e o cartão do Início). */
function revalidarCompra() {
  revalidatePath("/sdc", "layout");
  revalidatePath("/logistica", "layout");
  revalidatePath("/eventos/[eventoId]/logistica", "page");
  revalidatePath("/inicio");
}

export async function registrarCompraDeVooAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcaoDaSdc(form, registrarCompraDeVooPelaSdcSchema, async (dados, sdc) => {
    const { referencia } = await registrarCompraDeVoo(dados, sdc, new Date());
    revalidarCompra();
    return `Compra do pedido ${referencia} registrada. O time de eventos confere e aprova o pagamento.`;
  });
}

export async function registrarReservaAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcaoDaSdc(form, registrarReservaPelaSdcSchema, async (dados, sdc) => {
    const { referencia } = await registrarReservaDeHospedagem(dados, sdc, new Date());
    revalidarCompra();
    return `Reserva do pedido ${referencia} registrada. O time de eventos confere e aprova o pagamento.`;
  });
}

/** "Estou cuidando", "Tenho um impedimento" (com o motivo) ou "Resolvi o impedimento": o time vê em Voos e Hospedagem. */
export async function informarAndamentoAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcaoDaSdc(form, informarAndamentoPelaSdcSchema, async (dados, sdc) => {
    const { referencia } = await informarAndamento(dados, sdc, new Date());
    revalidarCompra();
    if (dados.andamento === "IMPEDIDO") return `O time de eventos foi avisado do impedimento no pedido ${referencia}.`;
    return dados.andamento === "EM_ANDAMENTO" ? `Pedido ${referencia} marcado como em andamento.` : `Impedimento do pedido ${referencia} resolvido.`;
  });
}

// O sino da agência (docs/08 §10.5): ela só abre e marca como lidos os avisos dos pedidos dela.

const abrirAvisoSchema = z.object({ avisoId: z.uuid() });
const semCamposSchema = z.object({});

export async function abrirAvisoDaSdcAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcaoDaSdc(form, abrirAvisoSchema, async (dados, sdc) => {
    const destino = await abrirAvisoDaSdc(dados.avisoId, sdc, new Date());
    revalidatePath("/sdc", "layout");
    redirect(destino ?? "/sdc/avisos");
  });
}

export async function marcarTodosComoLidosDaSdcAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcaoDaSdc(form, semCamposSchema, async (_dados, sdc) => {
    const quantos = await marcarAvisosDaSdcComoLidos(sdc, new Date());
    revalidatePath("/sdc", "layout");
    return quantos === 0 ? "Nenhum aviso para marcar." : quantos === 1 ? "1 aviso marcado como lido." : `${quantos} avisos marcados como lidos.`;
  });
}
