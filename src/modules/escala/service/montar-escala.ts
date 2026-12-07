import { convocacaoAtiva, EscalaMudouError, type StatusEscala } from "../domain/convite";
import { transicaoDaConvocacao } from "../domain/convocacao";
import { ConflitoDeAgendaError, EscalaTravadaError, NaoEncontradoError, TransicaoInvalidaError, VagasEsgotadasError } from "../domain/erros";
import type { Deslocamento, MudancaDaConvocacao } from "../domain/schemas";
import { resumoDaMontagem } from "../domain/montagem";
import { ordenarLinhasDaEscala } from "../domain/ordem-das-funcoes";
import { escalaEditavel, eventoEncerrado } from "../domain/status-escala";
import { motivoDaTravaDaTrilha, type TipoDaTrilha, trilhaDaPessoa, trilhaEditavel } from "../domain/trilha";
import { contextoDasVagas, funcaoPermitidaNoTipo } from "../domain/funcoes-habilitadas";
import { calcularVagas, RegraVagasInvalidaError } from "../domain/vagas";
import { recalcularStatusDoEvento } from "./aprovacao";
import type { AoTrocarPrincipal, ConvocacaoTravada, EventoTravado, LinhaTravada, RepositorioMontagem } from "./portas";

// Casos de uso de "Montar escala" (docs/07 §6.2 e §4.10). Cada um trava o evento, confere se dá para mexer e grava;
// SEM_ESCALA vira RASCUNHO na primeira mudança.
// Evento: a trava é por trilha. As vagas mudam enquanto alguma trilha está em montagem (ou não aprovada); pôr, tirar ou
// trocar alguém de trilha exige a trilha daquela pessoa em montagem. Masterclass: a trava é a da escala inteira.

function motivoDaTrava(status: StatusEscala): string {
  switch (status) {
    case "AGUARDANDO_APROVACAO":
      return "A escala está com a líder para aprovação. Espere a decisão dela para mudar.";
    case "APROVADA":
    case "COMUNICADA":
      return "A escala já foi aprovada. Reabra a escala para mudar.";
    case "SEM_ESCALA":
    case "RASCUNHO":
    case "DEVOLVIDA":
      return "A escala não pode ser alterada agora.";
    default: {
      const desconhecido: never = status;
      throw new Error(`status de escala desconhecido: ${String(desconhecido)}`);
    }
  }
}

export async function travarEventoEditavel(repo: RepositorioMontagem, eventoId: string, instante: Date): Promise<EventoTravado> {
  const evento = await repo.travarEvento(eventoId);
  if (!evento) throw new NaoEncontradoError("Evento não encontrado.");
  if (eventoEncerrado(evento.status)) throw new EscalaTravadaError("O evento foi cancelado ou já terminou. A escala fica só para consulta.");
  const editavel = evento.masterclass ? escalaEditavel(evento.statusEscala) : (await repo.trilhasDoEvento(eventoId)).some((trilha) => trilhaEditavel(trilha.status));
  if (!editavel) throw new EscalaTravadaError(motivoDaTrava(evento.statusEscala));
  if (evento.statusEscala !== "SEM_ESCALA") return evento;
  await repo.comecarRascunho(eventoId, instante);
  return { ...evento, statusEscala: "RASCUNHO" };
}

/** A trilha em que a pessoa está (ou vai entrar) precisa estar em montagem ou não aprovada. Masterclass não tem trilha. */
async function exigirTrilhaEditavel(repo: RepositorioMontagem, evento: EventoTravado, tipo: TipoDaTrilha): Promise<void> {
  if (evento.masterclass) return;
  const trilha = (await repo.trilhasDoEvento(evento.id)).find((atual) => atual.tipo === tipo);
  if (trilha && !trilhaEditavel(trilha.status)) throw new EscalaTravadaError(motivoDaTravaDaTrilha(tipo, trilha.status));
}

async function linhaDoEvento(repo: RepositorioMontagem, eventoId: string, escalaId: string): Promise<LinhaTravada> {
  const linha = await repo.travarLinha(escalaId);
  if (!linha || linha.eventoId !== eventoId) throw new NaoEncontradoError("Esta função não está mais na escala. Recarregue a página.");
  return linha;
}

export async function confirmarVagas(
  repo: RepositorioMontagem,
  { eventoId, linhas, usuarioId, instante }: { eventoId: string; linhas: { escalaId: string; quantidade: number }[]; usuarioId: string; instante: Date },
): Promise<{ confirmadas: number }> {
  await travarEventoEditavel(repo, eventoId, instante);
  for (const { escalaId, quantidade } of linhas) {
    const linha = await linhaDoEvento(repo, eventoId, escalaId);
    await repo.definirVagas(escalaId, { quantidade, confirmadaPor: usuarioId, instante });
    await registrarVaga(repo, linha, { acao: "VAGAS_CONFIRMADAS", para: quantidade, usuarioId });
  }
  return { confirmadas: linhas.length };
}

/** Mudar o número desfaz a confirmação: quem monta confirma de novo. */
export async function alterarVagas(
  repo: RepositorioMontagem,
  { eventoId, escalaId, quantidade, usuarioId, instante }: { eventoId: string; escalaId: string; quantidade: number; usuarioId: string; instante: Date },
): Promise<void> {
  await travarEventoEditavel(repo, eventoId, instante);
  const linha = await linhaDoEvento(repo, eventoId, escalaId);
  await repo.definirVagas(escalaId, { quantidade, confirmadaPor: null, instante });
  await registrarVaga(repo, linha, { acao: "VAGAS_ALTERADAS", para: quantidade, usuarioId });
}

/** Função da regra sem número (`digitado`): cria a linha já confirmada, ou corrige e confirma a existente. */
export async function definirVagaDigitada(
  repo: RepositorioMontagem,
  { eventoId, funcao, quantidade, usuarioId, instante }: { eventoId: string; funcao: string; quantidade: number; usuarioId: string; instante: Date },
): Promise<{ escalaId: string }> {
  const evento = await travarEventoEditavel(repo, eventoId, instante);
  let digitada = false;
  try {
    digitada = calcularVagas(evento.regraVagas, {}, undefined, contextoDasVagas(evento)).pendencias.some((pendencia) => pendencia.funcao === funcao && "digitar" in pendencia);
  } catch (cause: unknown) {
    if (!(cause instanceof RegraVagasInvalidaError)) throw cause;
  }
  if (!digitada) throw new NaoEncontradoError("Esta função não é digitada na regra deste tipo de evento.");

  const existente = (await repo.linhasDoEvento(eventoId)).find((linha) => linha.funcao === funcao && linha.origem === "REGRA");
  if (existente) {
    await repo.definirVagas(existente.id, { quantidade, confirmadaPor: usuarioId, instante });
    await repo.registrar({ entidade: "VAGA", entidadeId: existente.id, eventoId, acao: "VAGA_DIGITADA", usuarioId, dados: { funcao, de: existente.quantidade, para: quantidade } });
    return { escalaId: existente.id };
  }
  const cadastrada = await repo.funcaoPorCodigo(funcao);
  if (!cadastrada) throw new NaoEncontradoError("A função não está cadastrada.");
  const escalaId = await repo.inserirLinha({
    eventoId,
    funcaoId: cadastrada.id,
    data: evento.dataInicio,
    quantidade,
    origem: "REGRA",
    confirmadaPor: usuarioId,
    instante,
  });
  await repo.registrar({ entidade: "VAGA", entidadeId: escalaId, eventoId, acao: "VAGA_DIGITADA", usuarioId, dados: { funcao, de: null, para: quantidade } });
  return { escalaId };
}

export async function adicionarVagaManual(
  repo: RepositorioMontagem,
  entrada: { eventoId: string; funcaoId: string; quantidade: number; usuarioId: string; instante: Date },
): Promise<{ escalaId: string; nomeDaFuncao: string }> {
  const evento = await travarEventoEditavel(repo, entrada.eventoId, entrada.instante);
  const funcao = await repo.funcaoPorId(entrada.funcaoId);
  if (!funcao) throw new NaoEncontradoError("A função não está cadastrada.");
  if (!funcaoPermitidaNoTipo(funcao.codigo, evento.funcoesHabilitadas ?? [])) {
    throw new TransicaoInvalidaError(`${funcao.nome} não está habilitada neste tipo de evento.`);
  }
  // A função acrescentada vale para o evento inteiro: a linha nasce no primeiro dia, como as linhas da regra.
  const data = evento.dataInicio;
  const repetida = (await repo.linhasDoEvento(entrada.eventoId)).some((linha) => linha.funcaoId === funcao.id && linha.data === data);
  if (repetida) throw new TransicaoInvalidaError(`${funcao.nome} já está na escala. Ajuste o número de vagas na linha dela.`);

  const escalaId = await repo.inserirLinha({ ...entrada, data, origem: "MANUAL", confirmadaPor: entrada.usuarioId });
  await repo.registrar({
    entidade: "VAGA",
    entidadeId: escalaId,
    eventoId: entrada.eventoId,
    acao: "VAGA_MANUAL_ADICIONADA",
    usuarioId: entrada.usuarioId,
    dados: { funcao: funcao.nome, data, quantidade: entrada.quantidade },
  });
  return { escalaId, nomeDaFuncao: funcao.nome };
}

export async function removerVagaManual(
  repo: RepositorioMontagem,
  { eventoId, escalaId, usuarioId, instante }: { eventoId: string; escalaId: string; usuarioId: string; instante: Date },
): Promise<{ nomeDaFuncao: string }> {
  await travarEventoEditavel(repo, eventoId, instante);
  const linha = await linhaDoEvento(repo, eventoId, escalaId);
  if (linha.origem !== "MANUAL") throw new TransicaoInvalidaError("Funções da regra não são removidas. Ajuste o número de vagas.");
  if (linha.ativas > 0) throw new TransicaoInvalidaError(`Tire as pessoas de ${linha.nomeDaFuncao} antes de remover a função.`);
  await repo.apagarLinha(escalaId, instante);
  await repo.registrar({
    entidade: "VAGA",
    entidadeId: escalaId,
    eventoId,
    acao: "VAGA_MANUAL_REMOVIDA",
    usuarioId,
    dados: { funcao: linha.nomeDaFuncao, data: linha.data, quantidade: linha.quantidade },
  });
  return { nomeDaFuncao: linha.nomeDaFuncao };
}

/**
 * Trilha em etapas (docs/07 §4.18, decisão do Vitor de 02/12/2026): a etapa Escala só abre com a etapa Vagas
 * concluída, então só entra gente na escala com o número de vagas confirmado em todas as funções. É a mesma conferência
 * do envio para aprovação. Tirar alguém e mudar o deslocamento continuam livres. Masterclass não tem trilha.
 */
async function exigirVagasConfirmadas(repo: RepositorioMontagem, evento: EventoTravado): Promise<void> {
  if (evento.masterclass) return;
  const linhas = ordenarLinhasDaEscala(await repo.linhasDoEvento(evento.id));
  const resumo = resumoDaMontagem(
    evento.regraVagas,
    { expectativa_publico: evento.expectativaPublico, pessoas_na_fila: evento.pessoasNaFila },
    linhas,
    (codigo) => linhas.find((linha) => linha.funcao === codigo)?.nomeDaFuncao ?? codigo,
    contextoDasVagas(evento),
  );
  if (!resumo.envio.pode) throw new EscalaTravadaError(`A etapa Escala abre quando as vagas estiverem confirmadas. ${resumo.envio.motivos.join(" ")}`);
}

export async function porNaVaga(
  repo: RepositorioMontagem,
  entrada: {
    eventoId: string;
    escalaId: string;
    pessoaId: string;
    sugestaoScore: number | null;
    /** Só "VOO": a pessoa entra já marcada como Avião, na trilha com voo. Sem ele, entra sem deslocamento, na sem voo. */
    deslocamento?: Extract<Deslocamento, "VOO">;
    usuarioId: string;
    instante: Date;
  },
): Promise<{ convocacaoId: string; nome: string; nomeDaFuncao: string }> {
  const evento = await travarEventoEditavel(repo, entrada.eventoId, entrada.instante);
  await exigirVagasConfirmadas(repo, evento);
  const linha = await linhaDoEvento(repo, entrada.eventoId, entrada.escalaId);
  const pessoa = await repo.pessoaEscalavel(entrada.pessoaId);
  if (!pessoa) throw new NaoEncontradoError("Pessoa não encontrada no cadastro de staff.");
  // Quem já está no evento (segunda função) continua na trilha em que está; quem entra agora vai para a pedida.
  const jaNoEvento = await repo.deslocamentoDaPessoa(entrada.eventoId, entrada.pessoaId);
  await exigirTrilhaEditavel(repo, evento, jaNoEvento ? trilhaDaPessoa(jaNoEvento.deslocamento) : trilhaDaPessoa(entrada.deslocamento ?? null));

  const existente = await repo.convocacaoNaLinha(entrada.escalaId, entrada.pessoaId);
  const transicao = transicaoDaConvocacao(existente?.status ?? null, "POR_NA_VAGA");
  if ("erro" in transicao || "apagar" in transicao) throw new TransicaoInvalidaError(`${pessoa.nome} já está em ${linha.nomeDaFuncao}.`);

  if (linha.ativas >= linha.quantidade) {
    throw new VagasEsgotadasError(`As ${linha.quantidade} vagas de ${linha.nomeDaFuncao} já estão preenchidas. Aumente o número de vagas antes.`);
  }
  // Segunda função no mesmo evento (planilha BD 2026: staff num dia e fotógrafo nos outros; DJ e som na Masterclass).
  // A primeira convocação ativa é a principal; as outras só marcam a função.
  const principal = !(await repo.ativaEmOutraLinhaDoEvento(entrada.eventoId, entrada.escalaId, entrada.pessoaId));
  const conflitos = await repo.conflitosDeAgenda(entrada.eventoId, entrada.pessoaId);
  if (conflitos.length > 0) throw new ConflitoDeAgendaError(`${pessoa.nome} já está na escala de ${conflitos.join(", ")}, com datas que coincidem.`);

  const dados = { usuarioId: entrada.usuarioId, sugestaoScore: entrada.sugestaoScore, principal, instante: entrada.instante };
  const incluida = (convocacaoId: string, de: string | null) =>
    repo.registrar({
      entidade: "CONVOCACAO",
      entidadeId: convocacaoId,
      eventoId: entrada.eventoId,
      acao: "CONVOCACAO_INCLUIDA",
      statusDe: de,
      statusPara: transicao.para,
      usuarioId: entrada.usuarioId,
      dados: { funcao: linha.nomeDaFuncao, principal },
    });
  // Quem entra agora (principal) entra na trilha pedida: Avião ou sem deslocamento. Vale também para quem volta a uma
  // linha de onde tinha saído: não herda o deslocamento antigo, que poderia pôr a pessoa numa trilha já aprovada.
  const entrarNaTrilha = async (convocacaoId: string) => {
    if (principal) await repo.atualizarConvocacao(convocacaoId, { deslocamento: entrada.deslocamento ?? null }, entrada.instante);
    await recalcularStatusDoEvento(repo, evento, entrada);
  };
  if (existente) {
    if (!(await repo.reativarConvocacao(existente.id, { de: existente.status, ...dados }))) throw new EscalaMudouError("a convocação mudou");
    await incluida(existente.id, existente.status);
    await entrarNaTrilha(existente.id);
    return { convocacaoId: existente.id, nome: pessoa.nome, nomeDaFuncao: linha.nomeDaFuncao };
  }
  const convocacaoId = await repo.inserirConvocacao({ escalaId: entrada.escalaId, pessoaId: entrada.pessoaId, ...dados });
  await incluida(convocacaoId, null);
  await entrarNaTrilha(convocacaoId);
  return { convocacaoId, nome: pessoa.nome, nomeDaFuncao: linha.nomeDaFuncao };
}

/**
 * A pessoa está saindo desta função mas continua em outra do mesmo evento: a outra convocação ativa mais antiga herda
 * a principal, com o deslocamento, a carona e a marcação de hotel, e quem guarda dados por convocação é avisado para
 * levá-los junto.
 */
export async function passarPrincipalAdiante(
  repo: RepositorioMontagem,
  convocacao: ConvocacaoTravada,
  { usuarioId, instante, aoTrocarPrincipal }: { usuarioId: string; instante: Date; aoTrocarPrincipal?: AoTrocarPrincipal },
): Promise<void> {
  if (!convocacao.principal || !convocacaoAtiva(convocacao.status)) return;
  const herdeira = await repo.outraAtivaMaisAntiga(convocacao.eventoId, convocacao.pessoaId, convocacao.id);
  if (!herdeira) return;
  await repo.passarPrincipal(convocacao.id, herdeira, instante);
  await aoTrocarPrincipal?.({ de: convocacao.id, para: herdeira });
  await repo.registrar({
    entidade: "CONVOCACAO",
    entidadeId: herdeira,
    eventoId: convocacao.eventoId,
    acao: "CONVOCACAO_ATUALIZADA",
    usuarioId,
    dados: { campos: ["principal"], herdouDe: convocacao.id },
  });
}

/** Nunca avisada (não recebeu copy nem respondeu): a linha some. Já avisada: vira CANCELADA e guarda o histórico. */
export async function tirarDaVaga(
  repo: RepositorioMontagem,
  {
    eventoId,
    convocacaoId,
    usuarioId,
    instante,
    aoTrocarPrincipal,
  }: { eventoId: string; convocacaoId: string; usuarioId: string; instante: Date; aoTrocarPrincipal?: AoTrocarPrincipal },
): Promise<{ nome: string; jaAvisada: boolean; pessoaId: string }> {
  const evento = await travarEventoEditavel(repo, eventoId, instante);
  const convocacao = await repo.travarConvocacao(convocacaoId);
  if (!convocacao || convocacao.eventoId !== eventoId) throw new NaoEncontradoError("A pessoa não está mais nesta escala.");
  const naEscala = await repo.deslocamentoDaPessoa(eventoId, convocacao.pessoaId);
  if (naEscala) await exigirTrilhaEditavel(repo, evento, trilhaDaPessoa(naEscala.deslocamento));

  const transicao = transicaoDaConvocacao(convocacao.status, "TIRAR_DA_VAGA", { avisada: convocacao.avisada });
  if ("erro" in transicao) throw new TransicaoInvalidaError(`${convocacao.nome} já não ocupa a vaga.`);
  // Antes de sair: apagar a convocação levaria junto o quarto e os vínculos dela.
  await passarPrincipalAdiante(repo, convocacao, { usuarioId, instante, aoTrocarPrincipal });
  if ("apagar" in transicao) {
    if (!(await repo.apagarConvocacao(convocacaoId, convocacao.status))) throw new EscalaMudouError("a convocação mudou");
    await repo.registrar({ entidade: "CONVOCACAO", entidadeId: convocacaoId, eventoId, acao: "CONVOCACAO_REMOVIDA", statusDe: convocacao.status, usuarioId });
    await recalcularStatusDoEvento(repo, evento, { usuarioId, instante });
    return { nome: convocacao.nome, jaAvisada: false, pessoaId: convocacao.pessoaId };
  }
  if (!(await repo.mudarConvocacao(convocacaoId, { de: convocacao.status, para: transicao.para, instante }))) {
    throw new EscalaMudouError("a convocação mudou");
  }
  await repo.registrar({
    entidade: "CONVOCACAO",
    entidadeId: convocacaoId,
    eventoId,
    acao: "CANCELADA",
    statusDe: convocacao.status,
    statusPara: transicao.para,
    usuarioId,
  });
  await recalcularStatusDoEvento(repo, evento, { usuarioId, instante });
  return { nome: convocacao.nome, jaAvisada: true, pessoaId: convocacao.pessoaId };
}

/**
 * Deslocamento, montagem e hotel são dados de logística: mudam em qualquer momento, menos com a escala (na Masterclass)
 * ou a trilha da pessoa (nos eventos) na mão da líder. Um campo por chamada.
 * Trocar o deslocamento de ou para Avião muda a pessoa de trilha: aí as duas trilhas precisam estar em montagem (a que
 * perde a pessoa e a que ganha), porque a composição que a líder aprovou mudaria.
 */
export async function atualizarConvocacao(
  repo: RepositorioMontagem,
  {
    eventoId,
    convocacaoId,
    mudanca,
    usuarioId,
    instante,
  }: { eventoId: string; convocacaoId: string; mudanca: MudancaDaConvocacao; usuarioId: string; instante: Date },
): Promise<void> {
  const evento = await repo.travarEvento(eventoId);
  if (!evento) throw new NaoEncontradoError("Evento não encontrado.");
  if (eventoEncerrado(evento.status)) throw new EscalaTravadaError("O evento foi cancelado ou já terminou. A escala fica só para consulta.");
  if (evento.masterclass && evento.statusEscala === "AGUARDANDO_APROVACAO") throw new EscalaTravadaError(motivoDaTrava(evento.statusEscala));
  const convocacao = await repo.travarConvocacao(convocacaoId);
  if (!convocacao || convocacao.eventoId !== eventoId || !convocacaoAtiva(convocacao.status)) {
    throw new NaoEncontradoError("A pessoa não está mais nesta escala.");
  }
  if (!evento.masterclass) {
    const trilhas = await repo.trilhasDoEvento(eventoId);
    const statusDa = (tipo: TipoDaTrilha) => trilhas.find((trilha) => trilha.tipo === tipo)?.status ?? "EM_MONTAGEM";
    const atual = trilhaDaPessoa((await repo.deslocamentoDaPessoa(eventoId, convocacao.pessoaId))?.deslocamento ?? null);
    if (statusDa(atual) === "AGUARDANDO_APROVACAO") throw new EscalaTravadaError(motivoDaTravaDaTrilha(atual, "AGUARDANDO_APROVACAO"));
    const destino = mudanca.campo === "deslocamento" ? trilhaDaPessoa(mudanca.deslocamento) : atual;
    if (destino !== atual) {
      for (const tipo of [atual, destino]) {
        if (!trilhaEditavel(statusDa(tipo))) throw new EscalaTravadaError(motivoDaTravaDaTrilha(tipo, statusDa(tipo)));
      }
    }
  }
  const { campo, ...valor } = mudanca;
  // O deslocamento e o hotel são da pessoa no evento: mesmo pedidos pela linha da segunda função, vão para a principal.
  const daPessoaNoEvento = campo === "deslocamento" || campo === "hotel";
  const alvo = daPessoaNoEvento && !convocacao.principal ? ((await repo.principalDaPessoa(eventoId, convocacao.pessoaId)) ?? convocacaoId) : convocacaoId;
  // Desmarcar à mão com a pessoa num quarto só é recusado se a escala for a única origem do hotel dela: com pedido de
  // voo "também precisa de hotel" ou acrescentada na Hospedagem, ela continua na lista e no quarto.
  if (mudanca.campo === "hotel" && !mudanca.precisaHotel && (await repo.noQuartoSoPelaEscala(alvo))) {
    throw new TransicaoInvalidaError(`${convocacao.nome} já está num quarto. Tire a pessoa do quarto em Hospedagem antes de desmarcar o hotel.`);
  }
  await repo.atualizarConvocacao(alvo, valor, instante);
  // docs/09 §7.1: o histórico leva o nome do campo e o valor (dados de logística, sem dado pessoal).
  await repo.registrar({
    entidade: "CONVOCACAO",
    entidadeId: alvo,
    eventoId,
    acao: "CONVOCACAO_ATUALIZADA",
    usuarioId,
    dados: { campos: [campo], ...valor },
  });
  if (campo === "deslocamento") await recalcularStatusDoEvento(repo, evento, { usuarioId, instante });
}

async function registrarVaga(
  repo: RepositorioMontagem,
  linha: LinhaTravada,
  { acao, para, usuarioId }: { acao: "VAGAS_CONFIRMADAS" | "VAGAS_ALTERADAS"; para: number; usuarioId: string },
): Promise<void> {
  await repo.registrar({
    entidade: "VAGA",
    entidadeId: linha.id,
    eventoId: linha.eventoId,
    acao,
    usuarioId,
    dados: { funcao: linha.funcao ?? linha.nomeDaFuncao, de: linha.quantidade, para },
  });
}
