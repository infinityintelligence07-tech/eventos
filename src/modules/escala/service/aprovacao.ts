import { EscalaMudouError, type StatusEscala } from "../domain/convite";
import { EnvioBloqueadoError, EscalaTravadaError, NaoEncontradoError, TransicaoInvalidaError } from "../domain/erros";
import { resumoDaMontagem } from "../domain/montagem";
import { type AcaoDaEscala, acaoRegistrada, eventoEncerrado, transicaoDaEscala } from "../domain/status-escala";
import { conclusaoDaEtapa, diaDoPrazo, type EtapaDaTrilha, marcosDaTrilha, prazoDaEtapa, statusDaTrilhaNoEvento } from "../domain/trilha";
import type { EventoTravado, RepositorioMontagem } from "./portas";

// Enviar, concluir (Masterclass), aprovar, não aprovar ("devolver" no código) e reabrir (docs/07 §4.1 e §11.1). Compare-and-set no status e registro_acao.
// Aprovar só registra (aprovado_por/em); nada é enviado às pessoas.

const MENSAGEM_TRANSICAO: Record<AcaoDaEscala, string> = {
  ENVIAR: "Só escalas em andamento ou não aprovadas vão para aprovação.",
  CONCLUIR: "Só escalas em andamento podem ser concluídas.",
  APROVAR: "Esta escala não está aguardando aprovação.",
  DEVOLVER: "Esta escala não está aguardando aprovação.",
  REABRIR: "Só escalas aprovadas ou comunicadas podem ser reabertas.",
};

async function travar(repo: RepositorioMontagem, eventoId: string): Promise<EventoTravado> {
  const evento = await repo.travarEvento(eventoId);
  if (!evento) throw new NaoEncontradoError("Evento não encontrado.");
  if (eventoEncerrado(evento.status)) throw new EscalaTravadaError("O evento foi cancelado ou já terminou. A escala fica só para consulta.");
  return evento;
}

async function aplicar(
  repo: RepositorioMontagem,
  evento: EventoTravado,
  acao: AcaoDaEscala,
  { usuarioId, instante, comentario, dados }: { usuarioId: string; instante: Date; comentario?: string | null; dados?: Record<string, unknown> },
): Promise<StatusEscala> {
  const transicao = transicaoDaEscala(evento.statusEscala, acao);
  if ("erro" in transicao) throw new TransicaoInvalidaError(MENSAGEM_TRANSICAO[acao]);
  const alterou = await repo.mudarStatusDaEscala(evento.id, {
    de: evento.statusEscala,
    para: transicao.para,
    instante,
    // Na Masterclass não há aprovação: fica registrado quem concluiu.
    aprovadoPor: acao === "APROVAR" || acao === "CONCLUIR" ? usuarioId : undefined,
    limparAprovacao: acao === "REABRIR",
  });
  if (!alterou) throw new EscalaMudouError("a escala mudou antes da ação");
  await repo.registrar({
    entidade: "ESCALA_DO_EVENTO",
    entidadeId: evento.id,
    eventoId: evento.id,
    acao: acaoRegistrada(acao),
    statusDe: evento.statusEscala,
    statusPara: transicao.para,
    comentario: comentario ?? null,
    usuarioId,
    dados,
  });
  // Masterclass não tem trilha: quem monta conclui a escala, sem prazo de envio nem de aprovação.
  if (!evento.masterclass) await levarParaAsTrilhas(repo, evento, acao, transicao.para, { usuarioId, instante, comentario });
  return transicao.para;
}

/** A etapa da trilha que a ação conclui: enviar é de quem monta; aprovar, da líder. */
function etapaConcluida(acao: AcaoDaEscala): EtapaDaTrilha | null {
  if (acao === "ENVIAR") return "ENVIO";
  return acao === "APROVAR" ? "APROVACAO" : null;
}

/**
 * Trilhas (docs/07 §4.9): por enquanto a escala é enviada e aprovada por inteiro, então a ação do evento vale para as
 * duas. Cada trilha ganha a sua linha no histórico; quando a ação conclui uma etapa, a linha guarda o prazo que valia
 * no dia e se ele foi cumprido, para o atraso continuar visível depois de resolvido.
 */
async function levarParaAsTrilhas(
  repo: RepositorioMontagem,
  evento: EventoTravado,
  acao: AcaoDaEscala,
  para: StatusEscala,
  { usuarioId, instante, comentario }: { usuarioId: string; instante: Date; comentario?: string | null },
): Promise<void> {
  const status = statusDaTrilhaNoEvento(para);
  const trilhas = await repo.mudarTrilhas(evento.id, {
    status,
    instante,
    enviadaPor: acao === "ENVIAR" ? usuarioId : undefined,
    aprovadaPor: acao === "APROVAR" ? usuarioId : undefined,
    limparAprovacao: acao === "REABRIR",
  });
  const etapa = etapaConcluida(acao);
  const prazos = etapa ? await repo.prazosDasTrilhas() : null;
  for (const trilha of trilhas) {
    const prazo = etapa && prazos ? prazoDaEtapa(etapa, marcosDaTrilha(trilha.tipo, evento.dataInicio, prazos)) : null;
    await repo.registrar({
      entidade: "TRILHA_ESCALA",
      entidadeId: trilha.id,
      eventoId: evento.id,
      acao: acaoRegistrada(acao),
      statusDe: trilha.statusAnterior,
      statusPara: status,
      comentario: comentario ?? null,
      usuarioId,
      dados: { tipo: trilha.tipo, ...(etapa && prazo ? { etapa, prazo, ...conclusaoDaEtapa(prazo, diaDoPrazo(instante)) } : {}) },
    });
  }
}

/**
 * `statusEsperado` é o que estava na tela: se mudou, é conflito (outra pessoa enviou ou a líder não aprovou).
 * Masterclass não passa por aprovação: com as mesmas conferências, a escala já sai aprovada (`semAprovacao`).
 */
export async function enviarParaAprovacao(
  repo: RepositorioMontagem,
  { eventoId, statusEsperado, usuarioId, instante }: { eventoId: string; statusEsperado: StatusEscala; usuarioId: string; instante: Date },
): Promise<{ vagasAbertas: number; semAprovacao: boolean }> {
  const evento = await travar(repo, eventoId);
  if (evento.statusEscala !== statusEsperado) throw new EscalaMudouError("a escala mudou desde que a tela abriu");

  const linhas = await repo.linhasDoEvento(eventoId);
  const resumo = resumoDaMontagem(
    evento.regraVagas,
    { expectativa_publico: evento.expectativaPublico, pessoas_na_fila: evento.pessoasNaFila },
    linhas.map((linha) => ({ ...linha })),
    (codigo) => linhas.find((linha) => linha.funcao === codigo)?.nomeDaFuncao ?? codigo,
  );
  if (!resumo.envio.pode) throw new EnvioBloqueadoError(resumo.envio.motivos);

  await aplicar(repo, evento, evento.masterclass ? "CONCLUIR" : "ENVIAR", {
    usuarioId,
    instante,
    dados: { vagas: resumo.vagas, preenchidas: resumo.preenchidas, vagasAbertas: resumo.vagasAbertas },
  });
  return { vagasAbertas: resumo.vagasAbertas, semAprovacao: evento.masterclass };
}

export async function aprovarEscala(
  repo: RepositorioMontagem,
  { eventoId, usuarioId, instante }: { eventoId: string; usuarioId: string; instante: Date },
): Promise<{ codigo: string | null }> {
  const evento = await travar(repo, eventoId);
  const linhas = await repo.linhasDoEvento(eventoId);
  const vagas = linhas.reduce((soma, linha) => soma + linha.quantidade, 0);
  const preenchidas = linhas.reduce((soma, linha) => soma + Math.min(linha.ativas, linha.quantidade), 0);
  await aplicar(repo, evento, "APROVAR", { usuarioId, instante, dados: { vagas, preenchidas } });
  return { codigo: evento.codigo };
}

export async function devolverEscala(
  repo: RepositorioMontagem,
  { eventoId, comentario, usuarioId, instante }: { eventoId: string; comentario: string | null; usuarioId: string; instante: Date },
): Promise<{ codigo: string | null }> {
  const evento = await travar(repo, eventoId);
  await aplicar(repo, evento, "DEVOLVER", { usuarioId, instante, comentario });
  return { codigo: evento.codigo };
}

/** Volta para RASCUNHO e limpa a aprovação; convocações e mensagens ficam. */
export async function reabrirEscala(
  repo: RepositorioMontagem,
  { eventoId, statusEsperado, motivo, usuarioId, instante }: { eventoId: string; statusEsperado: StatusEscala; motivo: string | null; usuarioId: string; instante: Date },
): Promise<void> {
  const evento = await travar(repo, eventoId);
  if (evento.statusEscala !== statusEsperado) throw new EscalaMudouError("a escala mudou desde que a tela abriu");
  await aplicar(repo, evento, "REABRIR", { usuarioId, instante, comentario: motivo });
}
