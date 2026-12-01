import { type AtorDaEscrita, type AtorSdcDaEscrita, bancoParaLeitura, type Executor, RegraDeNegocioError, transacao } from "@/fluxos/_base";
import { avisarDoImpedimento } from "@/fluxos/avisos";
import { criarRepositorioTrilhas, motivoDaTravaDaTrilha, trilhaEditavel } from "@/modules/escala";
import {
  criarRepositorioPedidos,
  criarRepositorioVoosPrevistos,
  type InformarAndamento,
  type RemoverVooPrevisto,
  type SalvarVooPrevisto,
  servicoDePedidos,
  servicoDeVoosPrevistos,
  type SituacaoDoVooDaPessoa,
  situacaoDoVooDaPessoa,
  type VooDaPessoa,
} from "@/modules/logistica";

import { traduzirErros } from "./comum";

// Voo previsto e liberação para a agência (docs/07 §4.11). Quem monta preenche o voo de quem vai de avião antes de
// enviar a trilha com voo; a líder aprova vendo as datas; na aprovação, o que foi preenchido vira pedido.

/**
 * O voo previsto mexe no que a líder vai aprovar: só com a pessoa na escala como Avião e com a trilha com voo em
 * montagem (ou não aprovada). Com a trilha na mão da líder ou aprovada, fica travado como o resto da trilha.
 */
async function exigirTrilhaComVooEmMontagem(tx: Executor, eventoId: string, pessoaId: string): Promise<void> {
  // Trava o evento antes de ler as trilhas: enviar ou aprovar ao mesmo tempo espera esta decisão (e vice-versa).
  if (!(await criarRepositorioPedidos(tx).travarEvento(eventoId))) throw new RegraDeNegocioError("Evento não encontrado. Recarregue a página.");
  const trilhas = criarRepositorioTrilhas(tx);
  if (!(await trilhas.pessoasDeAviao(eventoId)).includes(pessoaId)) {
    throw new RegraDeNegocioError("Esta pessoa não está na escala deste evento como Avião. Marque o deslocamento Avião antes de preencher o voo.");
  }
  const comVoo = (await trilhas.estados(eventoId)).find((trilha) => trilha.tipo === "COM_VOO");
  if (comVoo && !trilhaEditavel(comVoo.status)) throw new RegraDeNegocioError(motivoDaTravaDaTrilha("COM_VOO", comVoo.status));
}

export function salvarVooPrevisto(entrada: SalvarVooPrevisto, ator: AtorDaEscrita, agora: Date): Promise<{ nome: string }> {
  return traduzirErros(() =>
    transacao(ator, async (tx) => {
      await exigirTrilhaComVooEmMontagem(tx, entrada.eventoId, entrada.pessoaId);
      return servicoDeVoosPrevistos.salvarVooPrevisto(criarRepositorioPedidos(tx), criarRepositorioVoosPrevistos(tx), entrada, { usuarioId: ator.usuarioId, instante: agora });
    }),
  );
}

export function removerVooPrevisto(entrada: RemoverVooPrevisto, ator: AtorDaEscrita, agora: Date): Promise<void> {
  return traduzirErros(() =>
    transacao(ator, async (tx) => {
      await exigirTrilhaComVooEmMontagem(tx, entrada.eventoId, entrada.pessoaId);
      await servicoDeVoosPrevistos.removerVooPrevisto(criarRepositorioVoosPrevistos(tx), entrada, { usuarioId: ator.usuarioId, instante: agora });
    }),
  );
}

/** Chamado pelo fluxo de enviar a trilha com voo, na mesma transação: os nomes de quem está sem o voo preenchido. */
export async function quemEstaSemDadosDeVoo(tx: Executor, eventoId: string): Promise<string[]> {
  return servicoDeVoosPrevistos.quemEstaSemDadosDeVoo(criarRepositorioVoosPrevistos(tx), eventoId, await criarRepositorioTrilhas(tx).pessoasDeAviao(eventoId));
}

/**
 * Chamado pelo fluxo de aprovar, na mesma transação da aprovação da trilha com voo: o voo previsto de quem ainda não
 * tem pedido vira pedido para a agência. `semDados`: gente de avião que ficou sem pedido (não tinha voo previsto).
 */
export function liberarVoosDaTrilha(tx: Executor, { eventoId, usuarioId, agora }: { eventoId: string; usuarioId: string; agora: Date }): Promise<{ pedidos: string[]; semDados: number }> {
  return traduzirErros(async () =>
    servicoDeVoosPrevistos.liberarVoosPrevistos(
      criarRepositorioPedidos(tx),
      criarRepositorioVoosPrevistos(tx),
      { eventoId, deAviao: await criarRepositorioTrilhas(tx).pessoasDeAviao(eventoId) },
      { usuarioId, instante: agora },
    ),
  );
}

export type VooDeQuemVaiDeAviao = VooDaPessoa & { situacao: SituacaoDoVooDaPessoa };

/** O voo de cada pessoa de avião do evento (previsto, pedido ou emitido), para a Montar escala e a Aprovação. */
export async function carregarVoosDeQuemVaiDeAviao(eventoId: string): Promise<VooDeQuemVaiDeAviao[]> {
  const db = await bancoParaLeitura();
  const voos = await criarRepositorioVoosPrevistos(db).voosDasPessoas(eventoId, await criarRepositorioTrilhas(db).pessoasDeAviao(eventoId));
  return voos.map((voo) => ({ ...voo, situacao: situacaoDoVooDaPessoa(voo) }));
}

// ---------------------------------------------------------------------------------------------------------------------
// Andamento do pedido na agência: a própria agência informa na área dela; o time pode informar em nome dela.

export function informarAndamentoDoPedido(entrada: InformarAndamento, ator: AtorDaEscrita, agora: Date): Promise<{ referencia: string }> {
  return traduzirErros(() =>
    transacao(ator, async (tx) => {
      const resultado = await servicoDePedidos.informarAndamento(criarRepositorioPedidos(tx), entrada, { autor: { usuarioId: ator.usuarioId }, instante: agora });
      if (entrada.andamento === "IMPEDIDO") await avisarDoImpedimento(tx, { referencia: resultado.referencia, autorUsuarioId: ator.usuarioId, agora });
      return resultado;
    }),
  );
}

export function informarAndamentoPelaSdc(entrada: InformarAndamento, sdc: AtorSdcDaEscrita, agora: Date): Promise<{ referencia: string }> {
  return traduzirErros(() =>
    transacao(sdc, async (tx) => {
      const resultado = await servicoDePedidos.informarAndamento(criarRepositorioPedidos(tx), entrada, { autor: { acessoSdcId: sdc.acessoSdcId }, instante: agora });
      // A agência travou: o time e a líder ficam sabendo na hora, com o motivo.
      if (entrada.andamento === "IMPEDIDO") await avisarDoImpedimento(tx, { referencia: resultado.referencia, autorUsuarioId: null, agora });
      return resultado;
    }),
  );
}
