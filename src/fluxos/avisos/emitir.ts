import type { Executor } from "@/fluxos/_base";
import {
  avisoDeImpedimento,
  avisoDePedidosLiberados,
  avisoDeTrilhaAprovada,
  avisoDeTrilhaEnviada,
  avisoDeTrilhaNaoAprovada,
  avisoDeTrilhaReaberta,
  criarRepositorioAvisos,
  type NovoAviso,
} from "@/modules/avisos";
import { criarRepositorioTrilhas, marcosDaTrilha, type TipoDaTrilha } from "@/modules/escala";
import { criarRepositorioPedidos } from "@/modules/logistica";

// Avisos que nascem de uma ação (docs/07 §4.13): os outros fluxos chamam estas funções dentro da própria transação,
// depois de a ação dar certo. Se a ação for desfeita, o aviso vai junto.

/** Grava os avisos, menos os dos tipos que a líder desligou. Quem chama já está numa transação com registro. */
export async function avisar(tx: Executor, avisos: readonly NovoAviso[]): Promise<number> {
  if (avisos.length === 0) return 0;
  const repositorio = criarRepositorioAvisos(tx);
  const desligados = await repositorio.desligados();
  return repositorio.criar(avisos.filter((aviso) => !desligados.has(aviso.tipo)));
}

export type AcaoNaTrilha = "ENVIADA" | "APROVADA" | "NAO_APROVADA" | "REABERTA";

/**
 * Avisa da ação feita nas trilhas: enviada (para a líder), aprovada ou não aprovada (para o time). Lê o evento, os
 * prazos e quem fez depois da ação, na mesma transação.
 */
export async function avisarDasTrilhas(
  tx: Executor,
  { eventoId, tipos, acao, usuarioId, agora, voosParaAAgencia = 0 }: { eventoId: string; tipos: readonly TipoDaTrilha[]; acao: AcaoNaTrilha; usuarioId: string; agora: Date; voosParaAAgencia?: number },
): Promise<void> {
  if (tipos.length === 0) return;
  const repositorio = criarRepositorioTrilhas(tx);
  const evento = await repositorio.evento(eventoId);
  if (!evento || evento.masterclass) return;
  const [detalhes, prazos] = await Promise.all([repositorio.detalhes(eventoId), repositorio.prazos()]);
  const avisos = tipos.map((tipo): NovoAviso => {
    const detalhe = detalhes.find((trilha) => trilha.tipo === tipo);
    const marcos = marcosDaTrilha(tipo, evento.dataInicio, prazos);
    const base = { evento, tipo, autorUsuarioId: usuarioId, instante: agora };
    switch (acao) {
      case "ENVIADA":
        return avisoDeTrilhaEnviada({ ...base, por: detalhe?.enviadaPor ?? "alguém do time", aprovarAte: marcos.aprovacao });
      case "APROVADA":
        return avisoDeTrilhaAprovada({ ...base, por: detalhe?.aprovadaPor ?? "a líder", voosParaAAgencia });
      case "NAO_APROVADA":
        return avisoDeTrilhaNaoAprovada({ ...base, motivo: detalhe?.devolucao?.motivo ?? null, enviarAte: marcos.envio });
      case "REABERTA":
        return avisoDeTrilhaReaberta({ ...base, motivo: detalhe?.reabertura?.motivo ?? "", por: detalhe?.reabertura?.por ?? "a líder", enviarAte: marcos.envio });
      default: {
        const desconhecida: never = acao;
        throw new Error(`ação desconhecida: ${String(desconhecida)}`);
      }
    }
  });
  await avisar(tx, avisos);
}

/** Avisa a agência de pedidos novos do evento: os voos da trilha aprovada, um voo pedido à parte ou a hospedagem. */
export async function avisarAgenciaDePedidos(
  tx: Executor,
  { eventoId, oQue, quantidade, motivo, agora }: { eventoId: string; oQue: "VOO" | "HOSPEDAGEM"; quantidade: number; motivo: "TRILHA_APROVADA" | "PEDIDO_DO_TIME"; agora: Date },
): Promise<void> {
  if (quantidade <= 0) return;
  const evento = await criarRepositorioTrilhas(tx).evento(eventoId);
  if (!evento) return;
  await avisar(tx, [avisoDePedidosLiberados({ evento, oQue, quantidade, motivo, instante: agora })]);
}

/** A agência (ou o time, em nome dela) informou um impedimento no pedido: avisa o time e a líder, com o motivo. */
export async function avisarDoImpedimento(tx: Executor, { referencia, autorUsuarioId, agora }: { referencia: string; autorUsuarioId: string | null; agora: Date }): Promise<void> {
  const [pedido] = await criarRepositorioPedidos(tx).pedidos({ referencia });
  if (!pedido || pedido.andamento !== "IMPEDIDO" || !pedido.andamentoMotivo) return;
  await avisar(tx, [
    avisoDeImpedimento({
      pedido: { id: pedido.id, referencia: pedido.referencia, tipo: pedido.tipo, pessoaNome: pedido.pessoaNome },
      evento: pedido.evento,
      motivo: pedido.andamentoMotivo,
      autorUsuarioId,
      instante: agora,
    }),
  ]);
}
