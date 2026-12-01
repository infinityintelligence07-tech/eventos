import { dataEmSaoPaulo } from "../domain/datas";
import { ErroDaLogistica } from "../domain/erros";
import type { SalvarVooPrevisto } from "../domain/schemas";
import { semDadosDeVoo, trechosDoVooPrevisto, type VooPrevisto } from "../domain/voo-previsto";
import type { RepositorioVoosPrevistos } from "../repository/voos-previstos-repository";
import { type ContextoDaAcao, registrarPedidoDeVoo, type RepositorioPedidos } from "./pedidos";

// Voo previsto (docs/07 §4.11): quem monta preenche o voo de quem vai de avião antes de enviar a trilha com voo; a
// líder aprova vendo as datas; na aprovação, o que foi preenchido vira pedido para a agência.

/** Preenche ou corrige o voo previsto de uma pessoa do staff num evento que ainda vai acontecer. */
export async function salvarVooPrevisto(
  pedidos: RepositorioPedidos,
  previstos: RepositorioVoosPrevistos,
  { eventoId, pessoaId, ...dados }: SalvarVooPrevisto,
  { usuarioId, instante }: ContextoDaAcao,
): Promise<{ nome: string }> {
  const evento = await pedidos.travarEvento(eventoId);
  if (!evento) throw new ErroDaLogistica("Evento não encontrado. Recarregue a página.");
  if (evento.cancelado) throw new ErroDaLogistica("Este evento foi cancelado: não dá para prever voo para ele.");
  if (evento.dataFim < dataEmSaoPaulo(instante)) throw new ErroDaLogistica("Este evento já terminou: não dá para prever voo para ele.");
  const pessoa = await pedidos.staffAtivo(pessoaId);
  if (!pessoa) throw new ErroDaLogistica("Esta pessoa não está ativa no cadastro de staff. Confira em Pessoas.");
  const ativos = await pedidos.pedidosDeVooAtivos(eventoId, pessoaId);
  if (ativos.length > 0) throw new ErroDaLogistica(`${pessoa.nome} já tem o pedido ${ativos[0]} para este evento. Para mudar o voo, altere o pedido em Voos.`);

  const voo: VooPrevisto = {
    origemCidade: dados.origemCidade,
    destinoCidade: dados.destinoCidade,
    dataIda: dados.dataIda,
    dataVolta: dados.dataVolta ?? null,
    preferenciaIda: dados.preferenciaIda ?? null,
    preferenciaVolta: dados.preferenciaVolta ?? null,
    observacao: dados.observacao ?? null,
  };
  const resultado = await previstos.salvar(eventoId, pessoaId, voo, { usuarioId, instante });
  await previstos.registrar({ eventoId, pessoaId, acao: resultado === "CRIADO" ? "VOO_PREVISTO_PREENCHIDO" : "VOO_PREVISTO_ALTERADO", usuarioId, dados: { dataIda: voo.dataIda, dataVolta: voo.dataVolta } });
  return { nome: pessoa.nome };
}

export async function removerVooPrevisto(previstos: RepositorioVoosPrevistos, { eventoId, pessoaId }: { eventoId: string; pessoaId: string }, { usuarioId }: ContextoDaAcao): Promise<void> {
  if (!(await previstos.remover(eventoId, pessoaId))) throw new ErroDaLogistica("Esta pessoa não tem voo previsto neste evento. Recarregue a página.");
  await previstos.registrar({ eventoId, pessoaId, acao: "VOO_PREVISTO_REMOVIDO", usuarioId });
}

/** Quem vai de avião e ainda não tem o voo preenchido (nem previsto, nem pedido): com alguém aqui, a trilha não é enviada. */
export async function quemEstaSemDadosDeVoo(previstos: RepositorioVoosPrevistos, eventoId: string, deAviao: readonly string[]): Promise<string[]> {
  const faltam = semDadosDeVoo(await previstos.voosDasPessoas(eventoId, deAviao));
  if (faltam.length === 0) return [];
  const nomes = await previstos.nomes(faltam.map((voo) => voo.pessoaId));
  return faltam.map((voo) => nomes.get(voo.pessoaId) ?? "pessoa sem nome").sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/**
 * A trilha com voo foi aprovada: o voo previsto de quem ainda não tem pedido vira pedido para a agência. Quem já tem
 * pedido (feito antes, por fora da escala) fica como está, e o previsto que sobrou é descartado. Repetir não duplica:
 * depois da primeira vez não há mais voo previsto para converter, e quem tem pedido é pulado.
 */
export async function liberarVoosPrevistos(
  pedidos: RepositorioPedidos,
  previstos: RepositorioVoosPrevistos,
  { eventoId, deAviao }: { eventoId: string; deAviao: readonly string[] },
  contexto: ContextoDaAcao,
): Promise<{ pedidos: string[]; semDados: number }> {
  const criados: string[] = [];
  let semDados = 0;
  for (const voo of await previstos.voosDasPessoas(eventoId, deAviao)) {
    if (voo.pedidos.length > 0) {
      if (voo.previsto) await previstos.remover(eventoId, voo.pessoaId);
      continue;
    }
    if (!voo.previsto) {
      semDados += 1;
      continue;
    }
    const pedido = await registrarPedidoDeVoo(pedidos, { eventoId, pessoaId: voo.pessoaId, trechos: trechosDoVooPrevisto(voo.previsto), observacaoTime: voo.previsto.observacao ?? undefined, dataSolicitacao: undefined }, contexto);
    await previstos.remover(eventoId, voo.pessoaId);
    await previstos.registrar({ eventoId, pessoaId: voo.pessoaId, acao: "VOO_PREVISTO_LIBERADO", usuarioId: contexto.usuarioId, dados: { referencia: pedido.referencia } });
    criados.push(pedido.referencia);
  }
  return { pedidos: criados, semDados };
}
