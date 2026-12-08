import { EscalaMudouError, type StatusEscala } from "../domain/convite";
import { EnvioBloqueadoError, EscalaTravadaError, NaoEncontradoError, TransicaoInvalidaError } from "../domain/erros";
import { contextoDasVagas } from "../domain/funcoes-habilitadas";
import { resumoDaMontagem } from "../domain/montagem";
import { ordenarLinhasDaEscala } from "../domain/ordem-das-funcoes";
import { type AcaoDaEscala, acaoRegistrada, eventoEncerrado, transicaoDaEscala } from "../domain/status-escala";
import {
  type AcaoDaTrilha,
  conclusaoDaEtapa,
  diaDoPrazo,
  type EtapaDaTrilha,
  marcosDaTrilha,
  nomeDaTrilha,
  prazoDaEtapa,
  type StatusDaTrilha,
  statusDoEvento,
  type TipoDaTrilha,
  TIPOS_DE_TRILHA,
  transicaoDaTrilha,
  trilhaContaNoEvento,
} from "../domain/trilha";
import type { EventoTravado, RepositorioMontagem } from "./portas";

// Enviar, aprovar, não aprovar ("devolver" no código) e reabrir (docs/07 §4.1, §4.10 e §11.1).
// Evento: cada trilha (com voo, sem voo) anda sozinha, e evento.status_escala é o resumo delas. As ações "da escala"
// (sem trilha) valem para todas as trilhas que podem fazer aquela transição.
// Masterclass: não tem trilha nem aprovação; quem monta conclui a escala (CONCLUIR) e ela já fica aprovada.
// Aprovar só registra; nada é enviado às pessoas.

const MENSAGEM_TRANSICAO: Record<AcaoDaEscala, string> = {
  ENVIAR: "Só escalas em andamento ou não aprovadas vão para aprovação.",
  CONCLUIR: "Só escalas em andamento podem ser concluídas.",
  APROVAR: "Esta escala não está aguardando aprovação.",
  DEVOLVER: "Esta escala não está aguardando aprovação.",
  REABRIR: "Só escalas aprovadas ou comunicadas podem ser reabertas.",
};

function mensagemDaTrilha(acao: AcaoDaTrilha, tipo: TipoDaTrilha): string {
  const nome = nomeDaTrilha(tipo);
  switch (acao) {
    case "ENVIAR":
      return `A ${nome} só vai para aprovação quando está em montagem ou não aprovada.`;
    case "APROVAR":
    case "DEVOLVER":
      return `A ${nome} não está aguardando aprovação.`;
    case "REABRIR":
      return `Só dá para reabrir a ${nome} depois de aprovada.`;
    default: {
      const desconhecida: never = acao;
      throw new Error(`ação de trilha desconhecida: ${String(desconhecida)}`);
    }
  }
}

async function travar(repo: RepositorioMontagem, eventoId: string): Promise<EventoTravado> {
  const evento = await repo.travarEvento(eventoId);
  if (!evento) throw new NaoEncontradoError("Evento não encontrado.");
  if (eventoEncerrado(evento.status)) throw new EscalaTravadaError("O evento foi cancelado ou já terminou. A escala fica só para consulta.");
  return evento;
}

const aprovado = (status: StatusEscala) => status === "APROVADA" || status === "COMUNICADA";

/**
 * Refaz evento.status_escala a partir das trilhas que contam e grava se mudou. Ao virar aprovada, a aprovação do
 * evento é a da última trilha aprovada; ao deixar de ser, a aprovação do evento é limpa. Devolve o status que ficou.
 */
export async function sincronizarStatusDoEvento(repo: RepositorioMontagem, evento: EventoTravado, instante: Date): Promise<StatusEscala> {
  const [trilhas, pessoas] = await Promise.all([repo.trilhasDoEvento(evento.id), repo.pessoasPorTrilha(evento.id)]);
  const contam = trilhas.filter((trilha) => trilhaContaNoEvento(trilha.tipo, trilha.status, pessoas[trilha.tipo]));
  const novo = statusDoEvento(contam.map((trilha) => trilha.status), evento.statusEscala);
  if (novo === evento.statusEscala) return novo;

  const ultimaAprovada = [...contam].sort((a, b) => (b.aprovadaEm?.getTime() ?? 0) - (a.aprovadaEm?.getTime() ?? 0))[0];
  const alterou = await repo.mudarStatusDaEscala(evento.id, {
    de: evento.statusEscala,
    para: novo,
    instante,
    aprovacao: aprovado(novo) && !aprovado(evento.statusEscala) ? { por: ultimaAprovada?.aprovadaPor ?? null, em: ultimaAprovada?.aprovadaEm ?? instante } : undefined,
    limparAprovacao: aprovado(evento.statusEscala) && !aprovado(novo),
  });
  if (!alterou) throw new EscalaMudouError("a escala mudou antes da ação");
  return novo;
}

/**
 * Entrou ou saiu gente de avião: a trilha com voo pode ter passado a contar (ou deixado de contar) para a escala do
 * evento. Refaz o resumo e, se mudou, deixa registrado. Masterclass não tem trilha.
 */
export async function recalcularStatusDoEvento(repo: RepositorioMontagem, evento: EventoTravado, { usuarioId, instante }: { usuarioId: string; instante: Date }): Promise<void> {
  if (evento.masterclass) return;
  const novo = await sincronizarStatusDoEvento(repo, evento, instante);
  if (novo === evento.statusEscala) return;
  await repo.registrar({
    entidade: "ESCALA_DO_EVENTO",
    entidadeId: evento.id,
    eventoId: evento.id,
    acao: "STATUS_RECALCULADO",
    statusDe: evento.statusEscala,
    statusPara: novo,
    usuarioId,
    dados: { motivo: "mudou quem vai de avião" },
  });
}

/** A etapa da trilha que a ação conclui: enviar é de quem monta; aprovar, da líder. */
function etapaConcluida(acao: AcaoDaTrilha): EtapaDaTrilha | null {
  if (acao === "ENVIAR") return "ENVIO";
  return acao === "APROVAR" ? "APROVACAO" : null;
}

type Autoria = { usuarioId: string; instante: Date; comentario?: string | null; dados?: Record<string, unknown> };

/**
 * Faz a ação nas trilhas pedidas que podem fazê-la, refaz o resumo do evento e registra: uma linha da escala do evento
 * (como sempre) e uma por trilha. Quando a ação conclui uma etapa, a linha da trilha guarda o prazo que valia no dia e
 * se ele foi cumprido, para o atraso continuar visível depois de resolvido.
 */
async function agirNasTrilhas(
  repo: RepositorioMontagem,
  evento: EventoTravado,
  acao: AcaoDaTrilha,
  alvo: readonly TipoDaTrilha[],
  { usuarioId, instante, comentario, dados }: Autoria,
  semTrilha: string,
): Promise<{ status: StatusEscala; trilhas: TipoDaTrilha[] }> {
  const atuais = await repo.trilhasDoEvento(evento.id);
  let para: StatusDaTrilha | null = null;
  const tipos: TipoDaTrilha[] = [];
  for (const trilha of atuais) {
    if (!alvo.includes(trilha.tipo)) continue;
    const transicao = transicaoDaTrilha(trilha.status, acao);
    if ("erro" in transicao) continue;
    para = transicao.para;
    tipos.push(trilha.tipo);
  }
  if (para === null) throw new TransicaoInvalidaError(semTrilha);
  // Reabrir desfaz uma aprovação: o motivo é obrigatório e vai no aviso para o time (docs/07 §4.14).
  if (acao === "REABRIR" && (comentario ?? "").trim().length < 3) throw new TransicaoInvalidaError("Escreva o motivo para reabrir.");

  const mudadas = await repo.mudarTrilhas(evento.id, {
    tipos,
    status: para,
    instante,
    enviadaPor: acao === "ENVIAR" ? usuarioId : undefined,
    aprovadaPor: acao === "APROVAR" ? usuarioId : undefined,
    limparAprovacao: acao === "REABRIR",
  });
  const status = await sincronizarStatusDoEvento(repo, evento, instante);
  await repo.registrar({
    entidade: "ESCALA_DO_EVENTO",
    entidadeId: evento.id,
    eventoId: evento.id,
    acao: acaoRegistrada(acao),
    statusDe: evento.statusEscala,
    statusPara: status,
    comentario: comentario ?? null,
    usuarioId,
    dados: { ...dados, trilhas: tipos },
  });

  const etapa = etapaConcluida(acao);
  const prazos = etapa ? await repo.prazosDasTrilhas() : null;
  for (const trilha of mudadas) {
    const prazo = etapa && prazos ? prazoDaEtapa(etapa, marcosDaTrilha(trilha.tipo, evento.dataInicio, prazos)) : null;
    await repo.registrar({
      entidade: "TRILHA_ESCALA",
      entidadeId: trilha.id,
      eventoId: evento.id,
      acao: acaoRegistrada(acao),
      statusDe: trilha.statusAnterior,
      statusPara: para,
      comentario: comentario ?? null,
      usuarioId,
      dados: { tipo: trilha.tipo, ...(etapa && prazo ? { etapa, prazo, ...conclusaoDaEtapa(prazo, diaDoPrazo(instante)) } : {}) },
    });
  }
  return { status, trilhas: tipos };
}

/** Masterclass: a ação vale para a escala inteira, sem trilha. */
async function agirNaMasterclass(repo: RepositorioMontagem, evento: EventoTravado, acao: AcaoDaEscala, { usuarioId, instante, comentario, dados }: Autoria): Promise<StatusEscala> {
  const transicao = transicaoDaEscala(evento.statusEscala, acao);
  if ("erro" in transicao) throw new TransicaoInvalidaError(MENSAGEM_TRANSICAO[acao]);
  const alterou = await repo.mudarStatusDaEscala(evento.id, {
    de: evento.statusEscala,
    para: transicao.para,
    instante,
    // Na Masterclass não há aprovação: fica registrado quem concluiu.
    aprovacao: acao === "APROVAR" || acao === "CONCLUIR" ? { por: usuarioId, em: instante } : undefined,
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
  return transicao.para;
}

/** A ação "da escala" num evento: confere o status do evento, como sempre, e leva para todas as trilhas que podem. */
async function agirNaEscala(repo: RepositorioMontagem, evento: EventoTravado, acao: AcaoDaTrilha, autoria: Autoria): Promise<StatusEscala> {
  if (evento.masterclass) return agirNaMasterclass(repo, evento, acao, autoria);
  if ("erro" in transicaoDaEscala(evento.statusEscala, acao)) throw new TransicaoInvalidaError(MENSAGEM_TRANSICAO[acao]);
  return (await agirNasTrilhas(repo, evento, acao, TIPOS_DE_TRILHA, autoria, MENSAGEM_TRANSICAO[acao])).status;
}

/** As conferências do envio valem para a escala inteira: número de vagas confirmado e nenhuma função esperando dado. */
async function conferirAntesDeEnviar(repo: RepositorioMontagem, evento: EventoTravado) {
  const linhas = ordenarLinhasDaEscala(await repo.linhasDoEvento(evento.id));
  const resumo = resumoDaMontagem(
    evento.regraVagas,
    { expectativa_publico: evento.expectativaPublico, pessoas_na_fila: evento.pessoasNaFila },
    linhas,
    (codigo) => linhas.find((linha) => linha.funcao === codigo)?.nomeDaFuncao ?? codigo,
    contextoDasVagas(evento),
  );
  if (!resumo.envio.pode) throw new EnvioBloqueadoError(resumo.envio.motivos);
  return resumo;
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
  const resumo = await conferirAntesDeEnviar(repo, evento);
  const autoria = { usuarioId, instante, dados: { vagas: resumo.vagas, preenchidas: resumo.preenchidas, vagasAbertas: resumo.vagasAbertas } };
  if (evento.masterclass) await agirNaMasterclass(repo, evento, "CONCLUIR", autoria);
  else await agirNaEscala(repo, evento, "ENVIAR", autoria);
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
  await agirNaEscala(repo, evento, "APROVAR", { usuarioId, instante, dados: { vagas, preenchidas } });
  return { codigo: evento.codigo };
}

export async function devolverEscala(
  repo: RepositorioMontagem,
  { eventoId, comentario, usuarioId, instante }: { eventoId: string; comentario: string | null; usuarioId: string; instante: Date },
): Promise<{ codigo: string | null }> {
  const evento = await travar(repo, eventoId);
  await agirNaEscala(repo, evento, "DEVOLVER", { usuarioId, instante, comentario });
  return { codigo: evento.codigo };
}

/** Volta para RASCUNHO e limpa a aprovação; convocações e mensagens ficam. */
export async function reabrirEscala(
  repo: RepositorioMontagem,
  { eventoId, statusEsperado, motivo, usuarioId, instante }: { eventoId: string; statusEsperado: StatusEscala; motivo: string | null; usuarioId: string; instante: Date },
): Promise<void> {
  const evento = await travar(repo, eventoId);
  if (evento.statusEscala !== statusEsperado) throw new EscalaMudouError("a escala mudou desde que a tela abriu");
  await agirNaEscala(repo, evento, "REABRIR", { usuarioId, instante, comentario: motivo });
}

// ---------------------------------------------------------------------------------------------------------------------
// Por trilha (docs/07 §4.10).

type DaTrilha = { eventoId: string; tipo: TipoDaTrilha; usuarioId: string; instante: Date };

async function travarEventoComTrilhas(repo: RepositorioMontagem, eventoId: string): Promise<EventoTravado> {
  const evento = await travar(repo, eventoId);
  if (evento.masterclass) throw new TransicaoInvalidaError("Masterclass não tem trilha: a escala é concluída por quem monta.");
  return evento;
}

async function exigirStatusDaTrilha(repo: RepositorioMontagem, eventoId: string, tipo: TipoDaTrilha, esperado: StatusDaTrilha): Promise<void> {
  const atual = (await repo.trilhasDoEvento(eventoId)).find((trilha) => trilha.tipo === tipo);
  if (atual?.status !== esperado) throw new EscalaMudouError("a escala mudou desde que a tela abriu");
}

/**
 * Envia uma trilha para a líder. As conferências de vagas são as da escala inteira; a trilha precisa ter ao menos uma
 * pessoa (sem ninguém, não há o que aprovar). Vaga aberta não impede: a líder vê o aviso.
 */
export async function enviarTrilha(
  repo: RepositorioMontagem,
  { eventoId, tipo, statusEsperado, usuarioId, instante }: DaTrilha & { statusEsperado: StatusDaTrilha },
): Promise<{ codigo: string | null; pessoas: number; semClassificacao: number }> {
  const evento = await travarEventoComTrilhas(repo, eventoId);
  await exigirStatusDaTrilha(repo, eventoId, tipo, statusEsperado);
  const resumo = await conferirAntesDeEnviar(repo, evento);
  const pessoas = await repo.pessoasPorTrilha(eventoId);
  const naTrilha = tipo === "COM_VOO" ? pessoas.COM_VOO : pessoas.SEM_VOO + pessoas.semClassificacao;
  if (naTrilha === 0) {
    throw new EnvioBloqueadoError([
      tipo === "COM_VOO"
        ? "Ninguém da escala está marcado como Avião. Adicione quem vai de avião antes de enviar a escala de avião."
        : "Ninguém nesta escala ainda. Adicione as pessoas antes de enviar.",
    ]);
  }
  await agirNasTrilhas(
    repo,
    evento,
    "ENVIAR",
    [tipo],
    { usuarioId, instante, dados: { vagas: resumo.vagas, preenchidas: resumo.preenchidas, vagasAbertas: resumo.vagasAbertas, pessoasNaTrilha: naTrilha } },
    mensagemDaTrilha("ENVIAR", tipo),
  );
  return { codigo: evento.codigo, pessoas: naTrilha, semClassificacao: tipo === "SEM_VOO" ? pessoas.semClassificacao : 0 };
}

export async function aprovarTrilha(repo: RepositorioMontagem, { eventoId, tipo, usuarioId, instante }: DaTrilha): Promise<{ codigo: string | null }> {
  const evento = await travarEventoComTrilhas(repo, eventoId);
  const pessoas = await repo.pessoasPorTrilha(eventoId);
  const naTrilha = tipo === "COM_VOO" ? pessoas.COM_VOO : pessoas.SEM_VOO + pessoas.semClassificacao;
  await agirNasTrilhas(repo, evento, "APROVAR", [tipo], { usuarioId, instante, dados: { pessoasNaTrilha: naTrilha } }, mensagemDaTrilha("APROVAR", tipo));
  return { codigo: evento.codigo };
}

/** Não aprovar pede o motivo: quem montou precisa saber o que corrigir. O prazo de envio continua o original. */
export async function devolverTrilha(repo: RepositorioMontagem, { eventoId, tipo, motivo, usuarioId, instante }: DaTrilha & { motivo: string }): Promise<{ codigo: string | null }> {
  const evento = await travarEventoComTrilhas(repo, eventoId);
  if (motivo.trim().length === 0) throw new TransicaoInvalidaError("Escreva o motivo para não aprovar.");
  await agirNasTrilhas(repo, evento, "DEVOLVER", [tipo], { usuarioId, instante, comentario: motivo.trim() }, mensagemDaTrilha("DEVOLVER", tipo));
  return { codigo: evento.codigo };
}

/** Volta só esta trilha para a montagem e limpa a aprovação dela; a outra trilha fica como está. */
export async function reabrirTrilha(repo: RepositorioMontagem, { eventoId, tipo, motivo, usuarioId, instante }: DaTrilha & { motivo: string | null }): Promise<{ codigo: string | null }> {
  const evento = await travarEventoComTrilhas(repo, eventoId);
  await agirNasTrilhas(repo, evento, "REABRIR", [tipo], { usuarioId, instante, comentario: motivo }, mensagemDaTrilha("REABRIR", tipo));
  return { codigo: evento.codigo };
}
