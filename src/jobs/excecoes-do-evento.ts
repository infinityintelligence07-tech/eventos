import type { Executor } from "@/core/db/database";
import { registrarAcao } from "@/core/db/registro-acao";
import { avisoDeDataAlterada, avisoDeEventoCancelado, avisoDePedidosParaRevisar, criarRepositorioAvisos, type NovoAviso } from "@/modules/avisos";
import type { ExcecaoDoEvento } from "@/modules/eventos";
import { criarRepositorioPedidos, detalheDaDataAlterada, rotuloDaRevisao, servicoDePedidos } from "@/modules/logistica";

// Exceções que chegam pela sincronização com o IAM Control (docs/07 §4.14): a data do evento mudou, ele foi cancelado
// ou voltou a valer. Decisões do Vitor (01/12/2026): a aprovação das trilhas continua valendo e nada é cancelado
// sozinho. O que muda é registrado, os pedidos à agência ganham a marca "Revisar" e o time (e a agência) são avisados.

const ORIGEM = "sincronização com o IAM Control";

/**
 * `tx`: a transação do worker que acabou de gravar a mudança do evento. Tudo junto: se a marca ou o aviso falhar, a
 * mudança do evento também não fica gravada, e a próxima rodada da sincronização encontra a exceção de novo.
 */
export async function tratarExcecaoDoEvento(tx: Executor, eventoId: string, excecao: ExcecaoDoEvento, agora: Date): Promise<void> {
  {
    const pedidos = criarRepositorioPedidos(tx);
    const avisos = criarRepositorioAvisos(tx);
    const evento = { id: eventoId, codigo: excecao.codigo, nome: excecao.nome };
    const quem = { usuarioId: null, instante: agora };
    const novos: (NovoAviso | null)[] = [];

    if (excecao.data) {
      const { de, para } = excecao.data;
      const oQueMudou = detalheDaDataAlterada(de, para);
      // A data antiga fica no histórico: antes ela era trocada sem registro.
      await registrarAcao(tx, { origem: "SISTEMA", entidade: "EVENTO", entidadeId: eventoId, eventoId, acao: "DATA_ALTERADA", dados: { de, para, origem: ORIGEM } });
      // Evento que foi cancelado na mesma rodada: vale a marca do cancelamento, que é a mais forte.
      const marcados = excecao.cancelou ? [] : await servicoDePedidos.marcarPedidosParaRevisar(pedidos, { eventoId }, { motivo: "DATA_DO_EVENTO_MUDOU", detalhe: oQueMudou }, quem);
      novos.push(avisoDeDataAlterada({ evento, oQueMudou, pedidos: marcados.length, instante: agora }));
    }

    if (excecao.cancelou) {
      await registrarAcao(tx, { origem: "SISTEMA", entidade: "EVENTO", entidadeId: eventoId, eventoId, acao: "EVENTO_CANCELADO", dados: { origem: ORIGEM } });
      const marcados = await servicoDePedidos.marcarPedidosParaRevisar(pedidos, { eventoId }, { motivo: "EVENTO_CANCELADO", detalhe: null }, quem);
      novos.push(
        avisoDeEventoCancelado({ evento, pedidos: marcados.length, instante: agora }),
        avisoDePedidosParaRevisar({ evento, referencias: marcados.map((pedido) => pedido.referencia), porque: rotuloDaRevisao("EVENTO_CANCELADO"), detalhe: null, autorUsuarioId: null, chave: `revisar:${eventoId}:cancelado:${agora.toISOString()}` }),
      );
    }

    if (excecao.voltou) {
      await registrarAcao(tx, { origem: "SISTEMA", entidade: "EVENTO", entidadeId: eventoId, eventoId, acao: "EVENTO_REATIVADO", dados: { origem: ORIGEM } });
      await servicoDePedidos.desfazerRevisaoDoEvento(pedidos, { eventoId, motivo: "EVENTO_CANCELADO" });
    }

    const desligados = await avisos.desligados();
    await avisos.criar(novos.filter((aviso): aviso is NovoAviso => aviso !== null && !desligados.has(aviso.tipo)));
  }
}
