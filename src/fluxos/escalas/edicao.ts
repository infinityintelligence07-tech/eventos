import type { Executor } from "@/core/db/database";
import { type AtorDaEscrita, RegraDeNegocioError } from "@/fluxos/_base";
import { type AcaoNaTrilha, avisarAgenciaDePedidos, avisarDasTrilhas } from "@/fluxos/avisos";
import { liberarVoosDaTrilha, marcarRevisaoDaPessoa, quemEstaSemDadosDeVoo } from "@/fluxos/logistica";
import { transferirSolicitacaoDaConvocacao } from "@/modules/custos";
import * as escala from "@/modules/escala";
import { criarRepositorioPedidos, manterNoQuartoSemOrigem, transferirLogisticaDaConvocacao, vincularHotelDaPessoa, vincularPedidosDeVooDaPessoa } from "@/modules/logistica";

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
    // Saiu de vez da escala (não ficou em outra função) e tem voo pedido: o pedido fica para o time revisar. Nada é
    // cancelado sozinho (docs/07 §4.14).
    const aindaNaEscala = (await criarRepositorioPedidos(tx).convocacaoPrincipal(entrada.eventoId, resultado.pessoaId)) !== null;
    const pedidosParaRevisar = aindaNaEscala ? [] : await marcarRevisaoDaPessoa(tx, { eventoId: entrada.eventoId, pessoaId: resultado.pessoaId, motivo: "SAIU_DA_ESCALA", usuarioId: ator.usuarioId, agora });
    return { ...resultado, mantidaNoQuarto, pedidosParaRevisar };
  });
}

export function atualizarConvocacao(entrada: { eventoId: string; convocacaoId: string; mudanca: escala.MudancaDaConvocacao }, { ator, agora }: Quem) {
  return escrever(ator, async (tx) => {
    const trilhas = escala.criarRepositorioTrilhas(tx);
    const mudouODeslocamento = entrada.mudanca.campo === "deslocamento";
    const deAviaoAntes = mudouODeslocamento ? await trilhas.pessoasDeAviao(entrada.eventoId) : [];
    await escala.atualizarConvocacao(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora });
    // Quem ia de avião e deixou de ir: o voo já pedido fica para o time revisar.
    const pedidosParaRevisar: string[] = [];
    if (mudouODeslocamento) {
      const deAviaoDepois = new Set(await trilhas.pessoasDeAviao(entrada.eventoId));
      for (const pessoaId of deAviaoAntes.filter((id) => !deAviaoDepois.has(id))) {
        pedidosParaRevisar.push(...(await marcarRevisaoDaPessoa(tx, { eventoId: entrada.eventoId, pessoaId, motivo: "DEIXOU_DE_VOAR", usuarioId: ator.usuarioId, agora })));
      }
    }
    return { pedidosParaRevisar };
  });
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

const STATUS_DEPOIS: Record<AcaoNaTrilha, escala.StatusDaTrilha> = { ENVIADA: "AGUARDANDO_APROVACAO", APROVADA: "APROVADA", NAO_APROVADA: "DEVOLVIDA", REABERTA: "EM_MONTAGEM" };

/**
 * As ações da escala inteira valem para as trilhas que podem fazê-las: roda a ação e avisa só das trilhas que mudaram
 * (docs/07 §4.13). Devolve o resultado da ação e as trilhas mudadas.
 */
async function comAvisoDasTrilhas<T>(tx: Executor, eventoId: string, acao: AcaoNaTrilha, { ator, agora }: Quem, trabalho: () => Promise<T>, voos?: (mudadas: escala.TipoDaTrilha[]) => Promise<number>): Promise<T> {
  const trilhas = escala.criarRepositorioTrilhas(tx);
  const antes = await trilhas.estados(eventoId);
  const resultado = await trabalho();
  const depois = await trilhas.estados(eventoId);
  const mudadas = depois.filter((trilha) => trilha.status === STATUS_DEPOIS[acao] && antes.find((anterior) => anterior.tipo === trilha.tipo)?.status !== trilha.status).map((trilha) => trilha.tipo);
  await avisarDasTrilhas(tx, { eventoId, tipos: mudadas, acao, usuarioId: ator.usuarioId, agora, voosParaAAgencia: voos ? await voos(mudadas) : 0 });
  return resultado;
}

/** Os voos da trilha com voo aprovada viram pedidos, e a agência é avisada deles. */
async function liberarVoosEAvisar(tx: Executor, eventoId: string, { ator, agora }: Quem) {
  const voos = await liberarVoosDaTrilha(tx, { eventoId, usuarioId: ator.usuarioId, agora });
  await avisarAgenciaDePedidos(tx, { eventoId, oQue: "VOO", quantidade: voos.pedidos.length, motivo: "TRILHA_APROVADA", agora });
  return voos;
}

export function enviarParaAprovacao(entrada: { eventoId: string; statusEsperado: "RASCUNHO" | "DEVOLVIDA" }, quem: Quem) {
  const { ator, agora } = quem;
  return escrever(ator, (tx) => comAvisoDasTrilhas(tx, entrada.eventoId, "ENVIADA", quem, () => escala.enviarParaAprovacao(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora })));
}

/** Aprovar a escala inteira aprova também a trilha com voo: o voo previsto de quem não tem pedido vai para a agência. */
export function aprovarEscala(entrada: { eventoId: string }, quem: Quem) {
  const { ator, agora } = quem;
  return escrever(ator, async (tx) => {
    let voos: { pedidos: string[]; semDados: number } = { pedidos: [], semDados: 0 };
    const resultado = await comAvisoDasTrilhas(
      tx,
      entrada.eventoId,
      "APROVADA",
      quem,
      () => escala.aprovarEscala(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora }),
      async () => {
        const comVoo = (await escala.criarRepositorioTrilhas(tx).estados(entrada.eventoId)).find((trilha) => trilha.tipo === "COM_VOO");
        if (comVoo?.status === "APROVADA") voos = await liberarVoosEAvisar(tx, entrada.eventoId, quem);
        return voos.pedidos.length;
      },
    );
    return { ...resultado, voos };
  });
}

export function devolverEscala(entrada: { eventoId: string; comentario?: string }, quem: Quem) {
  const { ator, agora } = quem;
  return escrever(ator, (tx) =>
    comAvisoDasTrilhas(tx, entrada.eventoId, "NAO_APROVADA", quem, () => escala.devolverEscala(montagem(tx), { ...entrada, comentario: entrada.comentario ?? null, usuarioId: ator.usuarioId, instante: agora })),
  );
}

/** Na escala com trilhas o motivo é obrigatório (o serviço confere); na Masterclass, que não tem aprovação, continua opcional. */
export function reabrirEscala(entrada: { eventoId: string; statusEsperado: "APROVADA" | "COMUNICADA"; motivo?: string }, quem: Quem) {
  const { ator, agora } = quem;
  return escrever(ator, (tx) =>
    comAvisoDasTrilhas(tx, entrada.eventoId, "REABERTA", quem, () => escala.reabrirEscala(montagem(tx), { ...entrada, motivo: entrada.motivo ?? null, usuarioId: ator.usuarioId, instante: agora })),
  );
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
      if (semVoo.length > 0) throw new RegraDeNegocioError(`Preencha o voo de ${listar(semVoo)} antes de enviar a escala de avião.`);
    }
    await avisarDasTrilhas(tx, { eventoId: entrada.eventoId, tipos: [entrada.tipo], acao: "ENVIADA", usuarioId: ator.usuarioId, agora });
    return resultado;
  });
}

/** Aprovar a trilha com voo libera para a agência: o voo previsto de quem ainda não tem pedido vira pedido. */
export function aprovarTrilha(entrada: Trilha, quem: Quem) {
  const { ator, agora } = quem;
  return escrever(ator, async (tx) => {
    const resultado = await escala.aprovarTrilha(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora });
    const voos = entrada.tipo === "COM_VOO" ? await liberarVoosEAvisar(tx, entrada.eventoId, quem) : { pedidos: [], semDados: 0 };
    await avisarDasTrilhas(tx, { eventoId: entrada.eventoId, tipos: [entrada.tipo], acao: "APROVADA", usuarioId: ator.usuarioId, agora, voosParaAAgencia: voos.pedidos.length });
    return { ...resultado, voos };
  });
}

export function devolverTrilha(entrada: Trilha & { motivo: string }, { ator, agora }: Quem) {
  return escrever(ator, async (tx) => {
    const resultado = await escala.devolverTrilha(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora });
    await avisarDasTrilhas(tx, { eventoId: entrada.eventoId, tipos: [entrada.tipo], acao: "NAO_APROVADA", usuarioId: ator.usuarioId, agora });
    return resultado;
  });
}

/** Reabrir não cancela nenhum pedido que já está com a agência; o time é avisado, com o motivo. */
export function reabrirTrilha(entrada: Trilha & { motivo: string }, { ator, agora }: Quem) {
  return escrever(ator, async (tx) => {
    const resultado = await escala.reabrirTrilha(montagem(tx), { ...entrada, usuarioId: ator.usuarioId, instante: agora });
    await avisarDasTrilhas(tx, { eventoId: entrada.eventoId, tipos: [entrada.tipo], acao: "REABERTA", usuarioId: ator.usuarioId, agora });
    return resultado;
  });
}
