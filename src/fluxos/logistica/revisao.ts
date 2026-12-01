import { type AtorDaEscrita, bancoParaLeitura, type Executor, transacao } from "@/fluxos/_base";
import { avisar } from "@/fluxos/avisos";
import { avisoDePedidoAlterado, avisoDePedidoCancelado, avisoDePedidosParaRevisar } from "@/modules/avisos";
import { criarRepositorioTrilhas } from "@/modules/escala";
import { criarRepositorioPedidos, criarRepositorioVoosPrevistos, type MotivoDeRevisao, type PedidoDaSdc, rotuloDaRevisao, servicoDePedidos } from "@/modules/logistica";

import { traduzirErros } from "./comum";

// "Revisar" (docs/07 §4.14): pedido à agência que deixou de valer como está. Decisão do Vitor (01/12/2026): só sinaliza.
// Nada é cancelado sozinho; alguém do time decide alterar, cancelar ou manter.

/**
 * A pessoa saiu da escala ou deixou de ir de avião: os pedidos de voo ativos dela neste evento ganham a marca e o time é
 * avisado. Chamado pelo fluxo da escala, na mesma transação. Devolve as referências marcadas.
 */
export async function marcarRevisaoDaPessoa(
  tx: Executor,
  { eventoId, pessoaId, motivo, usuarioId, agora }: { eventoId: string; pessoaId: string; motivo: Extract<MotivoDeRevisao, "SAIU_DA_ESCALA" | "DEIXOU_DE_VOAR">; usuarioId: string; agora: Date },
): Promise<string[]> {
  const marcados = await servicoDePedidos.marcarPedidosParaRevisar(criarRepositorioPedidos(tx), { eventoId, pessoaId, tipo: "VOO" }, { motivo, detalhe: null }, { usuarioId, instante: agora });
  if (marcados.length === 0) return [];
  const evento = await criarRepositorioTrilhas(tx).evento(eventoId);
  const nome = (await criarRepositorioVoosPrevistos(tx).nomes([pessoaId])).get(pessoaId) ?? null;
  const referencias = marcados.map((pedido) => pedido.referencia);
  // Quem fez a troca recebe também: o pedido é uma pendência nova, não o eco da ação dele.
  const aviso = evento && avisoDePedidosParaRevisar({ evento, referencias, porque: rotuloDaRevisao(motivo), detalhe: null, pessoaNome: nome, autorUsuarioId: null, chave: `revisar:${eventoId}:${pessoaId}:${motivo}:${agora.toISOString()}` });
  if (aviso) await avisar(tx, [aviso]);
  return referencias;
}

/** O time decidiu manter o pedido como está: a marca sai e a justificativa fica no histórico. */
export function manterPedidoComoEsta(entrada: { pedidoId: string; justificativa: string }, ator: AtorDaEscrita): Promise<{ referencia: string }> {
  return traduzirErros(() => transacao(ator, (tx) => servicoDePedidos.manterPedido(criarRepositorioPedidos(tx), entrada, { usuarioId: ator.usuarioId })));
}

/** A agência fica sabendo que o time mexeu no pedido dela. Chamado pelos fluxos de alterar e de cancelar. */
export async function avisarAgenciaDaMudanca(tx: Executor, { referencia, mudanca, motivo, agora }: { referencia: string; mudanca: "ALTERADO" | "CANCELADO"; motivo?: string | null; agora: Date }): Promise<void> {
  const [pedido] = await criarRepositorioPedidos(tx).pedidos({ referencia });
  if (!pedido) return;
  const base = { pedido: { id: pedido.id, referencia: pedido.referencia, tipo: pedido.tipo, pessoaNome: pedido.pessoaNome }, evento: pedido.evento, instante: agora };
  // Com valor informado, a compra já tinha sido registrada alguma vez.
  const jaComprado = pedido.valorCentavos !== null;
  await avisar(tx, [mudanca === "ALTERADO" ? avisoDePedidoAlterado({ ...base, jaComprado }) : avisoDePedidoCancelado({ ...base, jaComprado, motivo: motivo ?? null })]);
}

export type PedidoParaRevisar = Pick<PedidoDaSdc, "id" | "referencia" | "tipo" | "situacao" | "pessoaNome" | "valorCentavos" | "atualizadoEm"> & {
  motivo: MotivoDeRevisao;
  detalhe: string | null;
  evento: { id: string; codigo: string | null; nome: string };
};

const paraRevisar = (pedido: PedidoDaSdc): PedidoParaRevisar[] =>
  pedido.revisarMotivo
    ? [{ id: pedido.id, referencia: pedido.referencia, tipo: pedido.tipo, situacao: pedido.situacao, pessoaNome: pedido.pessoaNome, valorCentavos: pedido.valorCentavos, atualizadoEm: pedido.atualizadoEm, motivo: pedido.revisarMotivo, detalhe: pedido.revisarDetalhe, evento: pedido.evento }]
    : [];

/** Os pedidos marcados "Revisar": todos, ou só os de um evento (o Resumo do evento e as faixas de Voos e Hospedagem). */
export async function carregarPedidosParaRevisar(filtro: { eventoId?: string } = {}): Promise<PedidoParaRevisar[]> {
  const pedidos = await criarRepositorioPedidos(await bancoParaLeitura()).pedidos({ paraRevisar: true, eventoId: filtro.eventoId });
  return pedidos.flatMap(paraRevisar).sort((a, b) => a.referencia.localeCompare(b.referencia));
}
