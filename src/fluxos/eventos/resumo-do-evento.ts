import { type AtorDaEscrita, bancoParaLeitura, ConflitoDeVersaoError, RegraDeNegocioError, transacao } from "@/fluxos/_base";
import {
  andamentoDoEvento,
  contextoDasVagas,
  criarConsultaDaEscala,
  dadosParaVagas,
  filaPresumida,
  criarRepositorioVagas,
  type Etapa,
  gerarVagasDoEvento,
  proximoPasso,
  type ProximoPasso,
  ordenarLinhasDaEscala,
  resumoDaMontagem,
  type ResumoDaMontagem,
  type ResultadoGerarVagas,
  TipoDoEventoMudou,
  treinadorHabilitado,
  travarEventoNaOrdem,
  vagasTreinadorDaTela,
} from "@/modules/escala";
import { criarRepositorioEvento, dadosEditados, type EventoDoResumo, origemGravadaPelaTela, usaFila } from "@/modules/eventos";

// Resumo do evento (docs/07 §6.1, docs/08 §5): andamento, dados da turma, público e fila e vagas sugeridas.

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ResumoDoEvento = {
  evento: EventoDoResumo;
  usaFila: boolean;
  /** Metade do público: o que o cálculo usa enquanto a fila do evento está vazia. */
  filaPresumida: number | null;
  vagas: ResumoDaMontagem;
  andamento: Etapa[];
  proximoPasso: ProximoPasso;
};

const diaEMes = (instante: Date) =>
  instante.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });

/** Nulo = evento não encontrado. */
export async function carregarResumoDoEvento(eventoId: string): Promise<ResumoDoEvento | null> {
  if (!FORMATO_UUID.test(eventoId)) return null;
  const db = await bancoParaLeitura();
  const consulta = criarConsultaDaEscala(db);
  const [evento, daMontagem, linhas, funcoes] = await Promise.all([
    criarRepositorioEvento(db).dadosDoEvento(eventoId),
    consulta.eventoDaMontagem(eventoId),
    consulta.linhasDaTela(eventoId),
    consulta.funcoesAtivas(),
  ]);
  if (!evento || !daMontagem) return null;

  const nomes = new Map(funcoes.map((funcao) => [funcao.codigo, funcao.nome]));
  const vagas = resumoDaMontagem(
    daMontagem.regraVagas,
    dadosParaVagas(evento),
    ordenarLinhasDaEscala(linhas),
    (codigo) => nomes.get(codigo) ?? codigo,
    contextoDasVagas(daMontagem),
  );
  return {
    evento,
    usaFila: usaFila(evento.tipoSigla, evento.regraPedeFila),
    filaPresumida: filaPresumida(evento.expectativaPublico),
    vagas,
    andamento: andamentoDoEvento(evento.statusEscala, vagas, evento.aprovadoEm ? diaEMes(evento.aprovadoEm) : null),
    proximoPasso: proximoPasso(evento.statusEscala),
  };
}

export type ResultadoDosDados = { vagas: ResultadoGerarVagas["situacao"] };

/**
 * Grava público e fila e recalcula as vagas na mesma transação (linha confirmada não muda).
 * `atualizadoEm` é a versão da tela: se o evento mudou depois (outra pessoa ou a sincronização), pede para recarregar.
 */
export async function salvarDadosDoEvento(
  entrada: {
    eventoId: string;
    expectativaPublico: number | null;
    pessoasNaFila: number | null;
    atualizadoEm: string;
    vagasTreinadorInformado?: "1";
    vagasTreinador?: number | null;
  },
  ator: AtorDaEscrita,
  agora: Date,
): Promise<ResultadoDosDados> {
  try {
    return await transacao(ator, async (tx) => {
    const repositorio = criarRepositorioEvento(tx);
    const atual = await repositorio.dadosDoEvento(entrada.eventoId);
    if (!atual) throw new RegraDeNegocioError("Evento não encontrado.");
    // O advisory do tipo vem antes do UPDATE. Se o tipo mudou, o savepoint desfaz e tenta de novo.
    const travado = await tx.transaction((savepoint) => travarEventoNaOrdem(savepoint, entrada.eventoId));
    if (!travado) throw new RegraDeNegocioError("Evento não encontrado.");
    const dados = {
      ...dadosEditados(atual.tipoSigla, atual, entrada),
      vagasTreinador: vagasTreinadorDaTela(
        treinadorHabilitado(atual.funcoesHabilitadas),
        atual.vagasTreinador,
        entrada.vagasTreinadorInformado === "1",
        entrada.vagasTreinador ?? null,
      ),
    };
    const publicoOrigem = origemGravadaPelaTela(atual.expectativaPublico, dados.expectativaPublico, atual.publicoOrigem);
    const gravou = await repositorio.atualizarDadosDoEvento(entrada.eventoId, dados, {
      versaoEsperada: entrada.atualizadoEm,
      instante: agora,
      expectativaJaGravada: atual.expectativaPublico,
    });
    if (!gravou) throw new ConflitoDeVersaoError("o evento mudou desde que a tela abriu");
    await repositorio.registrarDadosAlterados(entrada.eventoId, {
      de: { expectativaPublico: atual.expectativaPublico, pessoasNaFila: atual.pessoasNaFila, publicoOrigem: atual.publicoOrigem, vagasTreinador: atual.vagasTreinador },
      para: { ...dados, publicoOrigem },
      usuarioId: ator.usuarioId,
    });
    const { situacao } = await gerarVagasDoEvento(criarRepositorioVagas(tx, { usuarioId: ator.usuarioId }), entrada.eventoId);
    return { vagas: situacao };
  });
  } catch (erro: unknown) {
    if (erro instanceof TipoDoEventoMudou) throw new RegraDeNegocioError(erro.message);
    throw erro;
  }
}
