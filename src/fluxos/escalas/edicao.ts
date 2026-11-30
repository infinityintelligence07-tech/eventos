import type { Executor } from "@/core/db/database";
import { type AtorDaEscrita, RegraDeNegocioError } from "@/fluxos/_base";
import { liberarVoosDaTrilha, quemEstaSemDadosDeVoo } from "@/fluxos/logistica";
import { transferirSolicitacaoDaConvocacao } from "@/modules/custos";
import * as escala from "@/modules/escala";
import { manterNoQuartoSemOrigem, transferirLogisticaDaConvocacao, vincularHotelDaPessoa, vincularPedidosDeVooDaPessoa } from "@/modules/logistica";

import { escrever } from "./comum";

// Montar escala: cada ação numa transação, com o evento travado (docs/07 §6.2).

type Quem = { ator: AtorDaEscrita; agora: Date };

const montagem = escala.criarRepositorioMontagem;

/** A pessoa saiu de uma função e ficou em outra do evento: quarto, pedidos à SDC e solicitação de custo seguem a pessoa. */
const levarVinculos =
  (tx: Executor): escala.AoTrocarPrincipal =>
  async (troca) => {
    await transferirLogisticaDaConvocacao(tx, troca);
    await transferirSolicitacaoDaConvocacao(tx, troca);
  };

export function confirmarVagas(entrada: { eventoId: string; linhas: { escalaId: string; quantidade: number }[] }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.confirmarVagas(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora }));
}

export function alterarVagas(entrada: { eventoId: string; escalaId: string; quantidade: number }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.alterarVagas(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora }));
}

export function definirVagaDigitada(entrada: { eventoId: string; funcao: string; quantidade: number }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.definirVagaDigitada(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora }));
}

export function adicionarVagaManual(entrada: { eventoId: string; funcaoId: string; quantidade: number }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.adicionarVagaManual(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora }));
}

export function removerVagaManual(entrada: { eventoId: string; escalaId: string }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.removerVagaManual(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora }));
}

/** `deAviao`: a pessoa entra já marcada como Avião, na trilha com voo. */
export function porNaVaga(entrada: { eventoId: string; escalaId: string; pessoaId: string; sugestaoScore?: number; deAviao?: boolean }, { ator, agora }: Quem) {
  return escrever(ator, async (tx) => {
    const { deAviao, ...resto } = entrada;
    const resultado = await escala.porNaVaga(montagem(tx), {
      ...resto,
      sugestaoScore: entrada.sugestaoScore ?? null,
      deslocamento: deAviao ? "VOO" : undefined,
      usuarioId: ator.usuarioId,
      instante: agora,
    });
    // O voo costuma ser pedido antes da escala: quem entra agora leva os pedidos de voo que já tinha neste evento.
    await vincularPedidosDeVooDaPessoa(tx, { eventoId: entrada.eventoId, pessoaId: entrada.pessoaId });
    // O hotel também: o quarto que ela já tinha se liga à convocação e a caixa "Hotel" nasce marcada se ela já estava na lista.
    await vincularHotelDaPessoa(tx, { eventoId: entrada.eventoId, pessoaId: entrada.pessoaId, instante: agora });
    return resultado;
  });
}

export function tirarDaVaga(entrada: { eventoId: string; convocacaoId: string }, { ator, agora }: Quem) {
  return escrever(ator, async (tx) => {
    const resultado = await escala.tirarDaVaga(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora, aoTrocarPrincipal: levarVinculos(tx) });
    // Sair da escala não tira ninguém do quarto: se a escala era a única origem do hotel, a pessoa fica como acrescentada na Hospedagem.
    const mantidaNoQuarto = await manterNoQuartoSemOrigem(tx, { eventoId: entrada.eventoId, pessoaId: resultado.pessoaId, usuarioId: ator.usuarioId, instante: agora, motivo: "SAIU_DA_ESCALA" });
    return { ...resultado, mantidaNoQuarto };
  });
}

export function atualizarConvocacao(entrada: { eventoId: string; convocacaoId: string; mudanca: escala.MudancaDaConvocacao }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.atualizarConvocacao(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora }));
}

export function registrarRespostaDoStaff(
  entrada: { eventoId: string; convocacaoId: string; resposta: "ACEITA" | "RECUSADA"; motivoRecusa?: string },
  { ator, agora }: Quem,
) {
  return escrever(ator, async (tx) => {
    const resultado = await escala.registrarRespostaDoStaff(montagem(tx), {
      ...entrada,
      motivoRecusa: entrada.motivoRecusa ?? null,
      usuarioId: ator.usuarioId,
      instante: agora,
      aoTrocarPrincipal: levarVinculos(tx),
    });
    if (entrada.resposta === "RECUSADA") {
      await manterNoQuartoSemOrigem(tx, { eventoId: entrada.eventoId, pessoaId: resultado.pessoaId, usuarioId: ator.usuarioId, instante: agora, motivo: "SAIU_DA_ESCALA" });
    }
    return resultado;
  });
}

export function enviarParaAprovacao(entrada: { eventoId: string; statusEsperado: "RASCUNHO" | "DEVOLVIDA" }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.enviarParaAprovacao(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora }));
}

/** Aprovar a escala inteira aprova também a trilha com voo: o voo previsto de quem não tem pedido vai para a agência. */
export function aprovarEscala(entrada: { eventoId: string }, { ator, agora }: Quem) {
  return escrever(ator, async (tx) => {
    const resultado = await escala.aprovarEscala(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora });
    const comVoo = (await escala.criarRepositorioTrilhas(tx).estados(entrada.eventoId)).find((trilha) => trilha.tipo === "COM_VOO");
    const voos = comVoo?.status === "APROVADA" ? await liberarVoosDaTrilha(tx, { eventoId: entrada.eventoId, usuarioId: ator.usuarioId, agora }) : { pedidos: [], semDados: 0 };
    return { ...resultado, voos };
  });
}

export function devolverEscala(entrada: { eventoId: string; comentario?: string }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.devolverEscala(montagem(tx), { ...entrada, comentario: entrada.comentario ?? null, usuarioId: ator.usuarioId, instante: agora }));
}

export function reabrirEscala(entrada: { eventoId: string; statusEsperado: "APROVADA" | "COMUNICADA"; motivo?: string }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.reabrirEscala(montagem(tx), { ...entrada, motivo: entrada.motivo ?? null, usuarioId: ator.usuarioId, instante: agora }));
}

// Por trilha (docs/07 §4.10): cada uma é enviada, aprovada, não aprovada e reaberta sozinha.

type Trilha = { eventoId: string; tipo: escala.TipoDaTrilha };

const listar = (nomes: string[]) => (nomes.length <= 3 ? nomes.join(", ") : `${nomes.slice(0, 3).join(", ")} e mais ${nomes.length - 3}`);

/**
 * A trilha com voo só vai para a líder com o voo de todo mundo preenchido (previsto ou já pedido): é o que ela aprova
 * e o que vai para a agência (docs/07 §4.11).
 */
export function enviarTrilha(entrada: Trilha & { statusEsperado: "EM_MONTAGEM" | "DEVOLVIDA" }, { ator, agora }: Quem) {
  return escrever(ator, async (tx) => {
    const resultado = await escala.enviarTrilha(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora });
    if (entrada.tipo === "COM_VOO") {
      const semVoo = await quemEstaSemDadosDeVoo(tx, entrada.eventoId);
      if (semVoo.length > 0) throw new RegraDeNegocioError(`Preencha o voo de ${listar(semVoo)} antes de enviar a trilha com voo.`);
    }
    return resultado;
  });
}

/** Aprovar a trilha com voo libera para a agência: o voo previsto de quem ainda não tem pedido vira pedido. */
export function aprovarTrilha(entrada: Trilha, { ator, agora }: Quem) {
  return escrever(ator, async (tx) => {
    const resultado = await escala.aprovarTrilha(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora });
    const voos = entrada.tipo === "COM_VOO" ? await liberarVoosDaTrilha(tx, { eventoId: entrada.eventoId, usuarioId: ator.usuarioId, agora }) : { pedidos: [], semDados: 0 };
    return { ...resultado, voos };
  });
}

export function devolverTrilha(entrada: Trilha & { motivo: string }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.devolverTrilha(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora }));
}

export function reabrirTrilha(entrada: Trilha & { motivo?: string }, { ator, agora }: Quem) {
  return escrever(ator, (tx) => escala.reabrirTrilha(montagem(tx), { ...entrada, motivo: entrada.motivo ?? null, usuarioId: ator.usuarioId, instante: agora }));
}
