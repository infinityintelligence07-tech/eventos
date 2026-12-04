import { quantidadeDe } from "@/app/(time)/_componentes/ui/formatos";

import { type EtapasDoEvento, etapasDoEvento, type FrenteDaEscala } from "./etapas";
import { dicaDaContagem, textoDePessoas } from "./montagem";
import {
  type EstadoDaTrilha,
  type MarcosDaTrilha,
  type PendenciaDaTrilha,
  type PrazosDasTrilhas,
  PRAZOS_PADRAO,
  type SituacaoDePrazo,
  situacaoDaTrilha,
  situacaoDePrazo,
  type StatusDaTrilha,
  type TipoDaTrilha,
  TIPOS_DE_TRILHA,
  trilhaAplicavel,
  trilhaContaNoEvento,
  trilhaEditavel,
} from "./trilha";

// Quadro das trilhas (docs/07 §4.12): todas as trilhas dos eventos que ainda vão acontecer, cada uma com o estado e o
// prazo da etapa que falta. É a base do Painel de controle por prazo e das abas Operacional, Tático e Geral do Dashboard.
// A unidade é a trilha, não o evento. Os estados não se sobrepõem; a situação de prazo é outro recorte das mesmas
// trilhas e não soma com eles. Puro: recebe as linhas já lidas.

export type TrilhaGravadaNoQuadro = {
  status: StatusDaTrilha;
  /** Dia (AAAA-MM-DD, São Paulo) do último envio. */
  enviadaEm: string | null;
  enviadaPor: string | null;
  /** Só com a trilha não aprovada: a última vez em que voltou. */
  devolucao: { em: string; motivo: string | null } | null;
};

export type EventoDoQuadro = {
  id: string;
  codigo: string | null;
  nome: string;
  dataInicio: string;
  dataFim: string;
  /** "Porto Alegre (RS)". */
  cidade: string | null;
  poloCodigo: string | null;
  tipoSigla: string | null;
  /** Marcado como "não precisa de voo". */
  semVoo: boolean;
  semHospedagem: boolean;
  vagas: number;
  /** Funções com o número de vagas ainda sem confirmar. */
  vagasSemConfirmar: number;
  /** Todo mundo da escala já recebeu a copy de escalação. */
  comunicada: boolean;
  preenchidas: number;
  pessoas: Record<TipoDaTrilha, number> & { semClassificacao: number };
  /** Gente de avião sem voo previsto nem pedido. */
  voosFaltando: number;
  /** Gente de avião com todos os pedidos de voo emitidos. */
  voosEmitidos: number;
  hotel: { precisam: number; comReserva: number };
  /** Pedidos de voo e de hospedagem que a agência ainda não confirmou. */
  pedidosAbertos: number;
  trilhas: Record<TipoDaTrilha, TrilhaGravadaNoQuadro>;
};

export type TrilhaDoQuadro = {
  /** `eventoId:tipo`. */
  chave: string;
  evento: Pick<EventoDoQuadro, "id" | "codigo" | "nome" | "dataInicio" | "dataFim" | "cidade" | "vagas" | "preenchidas"> & {
    /** Pessoas diferentes no evento inteiro: com voo, sem voo e sem classificação. */
    pessoasDistintas: number;
  };
  tipo: TipoDaTrilha;
  status: StatusDaTrilha;
  estado: Exclude<EstadoDaTrilha, "NAO_SE_APLICA">;
  /** Pessoas na trilha (na sem voo, com quem ainda não tem deslocamento informado). */
  pessoas: number;
  /** Só na sem voo. */
  semClassificacao: number;
  /** Só na com voo. */
  voosFaltando: number;
  marcos: MarcosDaTrilha;
  pendencia: PendenciaDaTrilha | null;
  /** Falta enviar e a trilha vai chegar à líder: como está o prazo dela. Nulo nas outras. */
  prazoDaLider: { prazo: string; dias: number; situacao: SituacaoDePrazo } | null;
  enviadaEm: string | null;
  enviadaPor: string | null;
  devolucao: TrilhaGravadaNoQuadro["devolucao"];
};

export type ContextoDoQuadro = {
  /** Dia de hoje em São Paulo. */
  hoje: string;
  prazos?: PrazosDasTrilhas;
  /** O evento é do polo de casa (a equipe é de lá, ninguém voa por padrão). */
  deCasa: (poloCodigo: string | null) => boolean;
};

/** As trilhas que se aplicam, na ordem dos eventos. Trilha que não se aplica não entra em nenhuma conta. */
export function montarQuadro(eventos: readonly EventoDoQuadro[], { hoje, prazos = PRAZOS_PADRAO, deCasa }: ContextoDoQuadro): TrilhaDoQuadro[] {
  return eventos.flatMap((evento) =>
    TIPOS_DE_TRILHA.flatMap((tipo): TrilhaDoQuadro[] => {
      const gravada = evento.trilhas[tipo];
      // Sem deslocamento informado a pessoa conta na sem voo, como na Montar escala.
      const pessoas = tipo === "SEM_VOO" ? evento.pessoas.SEM_VOO + evento.pessoas.semClassificacao : evento.pessoas.COM_VOO;
      const situacao = situacaoDaTrilha({
        tipo,
        status: gravada.status,
        aplicavel: trilhaAplicavel(tipo, { semVoo: evento.semVoo, deCasa: deCasa(evento.poloCodigo), pessoasDeAviao: evento.pessoas.COM_VOO }),
        pessoas,
        dataInicio: evento.dataInicio,
        hoje,
        prazos,
      });
      if (situacao.estado === "NAO_SE_APLICA") return [];
      const vaiParaALider = situacao.pendencia?.etapa === "ENVIO" && trilhaEditavel(gravada.status) && trilhaContaNoEvento(tipo, gravada.status, pessoas);
      return [
        {
          chave: `${evento.id}:${tipo}`,
          evento: {
            id: evento.id,
            codigo: evento.codigo,
            nome: evento.nome,
            dataInicio: evento.dataInicio,
            dataFim: evento.dataFim,
            cidade: evento.cidade,
            vagas: evento.vagas,
            preenchidas: evento.preenchidas,
            pessoasDistintas: evento.pessoas.COM_VOO + evento.pessoas.SEM_VOO + evento.pessoas.semClassificacao,
          },
          tipo,
          status: gravada.status,
          estado: situacao.estado,
          pessoas,
          semClassificacao: tipo === "SEM_VOO" ? evento.pessoas.semClassificacao : 0,
          voosFaltando: tipo === "COM_VOO" ? evento.voosFaltando : 0,
          marcos: situacao.marcos,
          pendencia: situacao.pendencia,
          prazoDaLider: vaiParaALider ? { prazo: situacao.marcos.aprovacao, ...situacaoDePrazo(situacao.marcos.aprovacao, hoje, prazos.diasDeAtencao) } : null,
          enviadaEm: gravada.enviadaEm,
          enviadaPor: gravada.enviadaPor,
          devolucao: gravada.status === "DEVOLVIDA" ? gravada.devolucao : null,
        },
      ];
    }),
  );
}

/**
 * A trilha em etapas de um evento do quadro (docs/07 §4.18), para as listas: a mesma conta da tela do evento, com o que
 * o quadro traz de todos os eventos de uma vez. Uma diferença: aqui a etapa Vagas olha só o número confirmado; função
 * esperando dado para calcular (fila, público) aparece na tela do evento.
 */
export function etapasDoEventoDoQuadro(evento: EventoDoQuadro, { hoje, prazos = PRAZOS_PADRAO, deCasa }: ContextoDoQuadro): EtapasDoEvento {
  const frente = (tipo: TipoDaTrilha): FrenteDaEscala & { aplicavel: boolean } => {
    const gravada = evento.trilhas[tipo];
    const pessoas = tipo === "SEM_VOO" ? evento.pessoas.SEM_VOO + evento.pessoas.semClassificacao : evento.pessoas.COM_VOO;
    const aplicavel = trilhaAplicavel(tipo, { semVoo: evento.semVoo, deCasa: deCasa(evento.poloCodigo), pessoasDeAviao: evento.pessoas.COM_VOO });
    const situacao = situacaoDaTrilha({ tipo, status: gravada.status, aplicavel, pessoas, dataInicio: evento.dataInicio, hoje, prazos });
    return {
      aplicavel,
      status: gravada.status,
      pessoas,
      liberacao: situacao.marcos.liberacao,
      liberada: hoje >= situacao.marcos.liberacao,
      pendencia: situacao.pendencia,
      enviadaNoDia: trilhaEditavel(gravada.status) ? null : gravada.enviadaEm,
      aprovadaNoDia: null,
    };
  };
  const aviao = frente("COM_VOO");
  const local = frente("SEM_VOO");
  const faltam = evento.vagas === 0 ? ["Adicione ao menos uma função com vagas."] : evento.vagasSemConfirmar > 0 ? [`${evento.vagasSemConfirmar === 1 ? "1 função" : `${evento.vagasSemConfirmar} funções`} sem número confirmado.`] : [];
  return etapasDoEvento({
    vagas: { total: evento.vagas, faltam },
    aviao: aviao.aplicavel ? { ...aviao, semDadosDeVoo: evento.voosFaltando } : null,
    local: { ...local, vagasAbertas: Math.max(0, evento.vagas - evento.preenchidas), semDeslocamento: evento.pessoas.semClassificacao },
    voos: { deAviao: evento.pessoas.COM_VOO, emitidos: evento.voosEmitidos },
    comunicada: evento.comunicada,
    hotel: { ...evento.hotel, naoSeAplica: evento.hotel.precisam === 0 || evento.semHospedagem },
  });
}

/** O prazo em palavras: "Atrasada há 3 dias", "Vence hoje", "Vence amanhã", "Vence em 2 dias", "Em 8 dias". */
export function rotuloDoPrazo({ dias, situacao }: { dias: number; situacao: SituacaoDePrazo }): string {
  if (dias < 0) return dias === -1 ? "Atrasada há 1 dia" : `Atrasada há ${-dias} dias`;
  if (dias === 0) return "Vence hoje";
  if (dias === 1) return "Vence amanhã";
  return situacao === "ATENCAO" ? `Vence em ${dias} dias` : `Em ${dias} dias`;
}

/**
 * Coluna Pessoas do quadro. Com voo: gente da trilha (já distinta). Sem voo: a mesma conta de pessoas e, ao lado,
 * as vagas preenchidas do evento — essas continuam somadas por função.
 */
export function textoDasPessoasNaTrilha(trilha: Pick<TrilhaDoQuadro, "tipo" | "pessoas"> & { evento: Pick<EventoDoQuadro, "vagas" | "preenchidas"> }): string {
  if (trilha.tipo === "COM_VOO") {
    if (trilha.pessoas === 0) return "Ninguém de avião";
    return trilha.pessoas === 1 ? "1 de avião" : `${trilha.pessoas.toLocaleString("pt-BR")} de avião`;
  }
  const gente = textoDePessoas(trilha.pessoas) ?? "Ninguém";
  if (trilha.evento.vagas <= 0) return trilha.pessoas === 0 ? "Vagas não definidas" : gente;
  return `${gente} · ${quantidadeDe(trilha.evento.preenchidas, trilha.evento.vagas, "vagas")}`;
}

export function dicaDasPessoasNaTrilha(trilha: Pick<TrilhaDoQuadro, "tipo"> & { evento: { preenchidas: number; pessoasDistintas: number } }): string | undefined {
  if (trilha.tipo === "COM_VOO") return undefined;
  return dicaDaContagem(trilha.evento.pessoasDistintas, trilha.evento.preenchidas);
}

/** A mais apertada primeiro; sem prazo correndo, pela liberação. */
function porPrazo(a: TrilhaDoQuadro, b: TrilhaDoQuadro): number {
  const prazoDe = (trilha: TrilhaDoQuadro) => trilha.pendencia?.prazo ?? trilha.marcos.liberacao;
  return prazoDe(a).localeCompare(prazoDe(b)) || a.evento.dataInicio.localeCompare(b.evento.dataInicio) || a.chave.localeCompare(b.chave);
}

// ---------------------------------------------------------------------------------------------------------------------
// Operacional (§9.1 da especificação): o que o time monta e envia.

export const RECORTES_DO_OPERACIONAL = ["criar", "preenchimento", "nao-aprovadas", "liberacao", "no-prazo", "atencao", "atrasadas"] as const;
export type RecorteDoOperacional = (typeof RECORTES_DO_OPERACIONAL)[number];

const ESTADO_DO_RECORTE: Partial<Record<RecorteDoOperacional, TrilhaDoQuadro["estado"]>> = {
  criar: "PENDENTE_DE_CRIACAO",
  preenchimento: "EM_PREENCHIMENTO",
  "nao-aprovadas": "DEVOLVIDA",
  liberacao: "AGUARDANDO_LIBERACAO",
};
const PRAZO_DO_RECORTE: Partial<Record<RecorteDoOperacional, SituacaoDePrazo>> = { "no-prazo": "NO_PRAZO", atencao: "ATENCAO", atrasadas: "ATRASADO" };

/** Falta enviar e o prazo já corre (liberada sem ninguém, em preenchimento ou não aprovada). */
export const faltaEnviar = (trilha: TrilhaDoQuadro) => trilha.pendencia?.etapa === "ENVIO";
export const faltaAprovar = (trilha: TrilhaDoQuadro) => trilha.pendencia?.etapa === "APROVACAO";

/** As trilhas do número clicado; sem recorte, todas as que falta enviar. */
export function trilhasDoOperacional(trilhas: readonly TrilhaDoQuadro[], recorte: RecorteDoOperacional | null): TrilhaDoQuadro[] {
  const estado = recorte ? ESTADO_DO_RECORTE[recorte] : undefined;
  const prazo = recorte ? PRAZO_DO_RECORTE[recorte] : undefined;
  return trilhas
    .filter((trilha) => {
      if (estado === "AGUARDANDO_LIBERACAO") return trilha.estado === estado;
      if (estado) return trilha.estado === estado && faltaEnviar(trilha);
      if (prazo) return faltaEnviar(trilha) && trilha.pendencia?.situacao === prazo;
      return faltaEnviar(trilha);
    })
    .sort(porPrazo);
}

export type NumerosDoOperacional = Record<"paraCriar" | "emPreenchimento" | "naoAprovadas" | "aguardandoLiberacao" | "noPrazo" | "emAtencao" | "atrasadas" | "aEnviar", number> & {
  /** Dia da próxima liberação entre as que aguardam. */
  proximaLiberacao: string | null;
};

export function numerosDoOperacional(trilhas: readonly TrilhaDoQuadro[]): NumerosDoOperacional {
  const quantas = (recorte: RecorteDoOperacional | null) => trilhasDoOperacional(trilhas, recorte).length;
  const aguardando = trilhasDoOperacional(trilhas, "liberacao");
  return {
    paraCriar: quantas("criar"),
    emPreenchimento: quantas("preenchimento"),
    naoAprovadas: quantas("nao-aprovadas"),
    aguardandoLiberacao: aguardando.length,
    noPrazo: quantas("no-prazo"),
    emAtencao: quantas("atencao"),
    atrasadas: quantas("atrasadas"),
    aEnviar: quantas(null),
    proximaLiberacao: aguardando[0]?.marcos.liberacao ?? null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Tático (§9.2): o que a líder aprova.

export const RECORTES_DO_TATICO = ["aguardando", "vencendo", "atrasadas", "em-risco"] as const;
export type RecorteDoTatico = (typeof RECORTES_DO_TATICO)[number];

/**
 * "Em risco": a trilha ainda não foi enviada, mas o prazo da líder já está em atenção ou vencido. Não dá para aprovar;
 * fica à parte das que aguardam aprovação.
 */
export const emRisco = (trilha: TrilhaDoQuadro) => trilha.prazoDaLider !== null && trilha.prazoDaLider.situacao !== "NO_PRAZO";

export function trilhasDoTatico(trilhas: readonly TrilhaDoQuadro[], recorte: RecorteDoTatico): TrilhaDoQuadro[] {
  const filtro: Record<RecorteDoTatico, (trilha: TrilhaDoQuadro) => boolean> = {
    aguardando: faltaAprovar,
    vencendo: (trilha) => faltaAprovar(trilha) && trilha.pendencia?.situacao === "ATENCAO",
    atrasadas: (trilha) => faltaAprovar(trilha) && trilha.pendencia?.situacao === "ATRASADO",
    "em-risco": emRisco,
  };
  const lista = trilhas.filter(filtro[recorte]);
  // Em risco, a ordem é pelo prazo da líder (é ele que está acabando), não pelo de quem monta.
  return recorte === "em-risco" ? lista.sort((a, b) => a.prazoDaLider!.prazo.localeCompare(b.prazoDaLider!.prazo) || a.chave.localeCompare(b.chave)) : lista.sort(porPrazo);
}

export type NumerosDoTatico = Record<"aguardando" | "vencendo" | "atrasadas" | "emRisco", number> & {
  /** Dia do envio mais antigo entre as que aguardam. */
  maisAntiga: string | null;
};

export function numerosDoTatico(trilhas: readonly TrilhaDoQuadro[]): NumerosDoTatico {
  const aguardando = trilhasDoTatico(trilhas, "aguardando");
  const envios = aguardando.flatMap((trilha) => (trilha.enviadaEm ? [trilha.enviadaEm] : [])).sort();
  return {
    aguardando: aguardando.length,
    vencendo: trilhasDoTatico(trilhas, "vencendo").length,
    atrasadas: trilhasDoTatico(trilhas, "atrasadas").length,
    emRisco: trilhasDoTatico(trilhas, "em-risco").length,
    maisAntiga: envios[0] ?? null,
  };
}

/** Trilhas que ainda não têm prazo correndo, pela data em que liberam. */
export function liberamEmBreve(trilhas: readonly TrilhaDoQuadro[], limite: number): TrilhaDoQuadro[] {
  return trilhasDoOperacional(trilhas, "liberacao").slice(0, limite);
}

// ---------------------------------------------------------------------------------------------------------------------
// Gestão (§9.4): eventos distintos em cada indicador. O mesmo evento pode estar em mais de um; os números não se somam.

export const RECORTES_DA_GESTAO = ["escala-pendente", "escala-atrasada", "logistica-pendente", "concluidos"] as const;
export type RecorteDaGestao = (typeof RECORTES_DA_GESTAO)[number];

/**
 * Evento concluído: todas as etapas da trilha dele com o check (docs/07 §4.18). Vagas confirmadas, as frentes que
 * contam aprovadas, todo mundo de avião com o voo emitido, a escala comunicada e, se alguém precisa de hotel, a
 * reserva registrada pela agência. Não depende do dia: é o mesmo "concluído" de `etapasDoEventoDoQuadro`.
 */
export function eventoConcluido(evento: EventoDoQuadro): boolean {
  const aprovadas = TIPOS_DE_TRILHA.every((tipo) => {
    const pessoas = tipo === "SEM_VOO" ? evento.pessoas.SEM_VOO + evento.pessoas.semClassificacao : evento.pessoas.COM_VOO;
    const { status } = evento.trilhas[tipo];
    return !trilhaContaNoEvento(tipo, status, pessoas) || status === "APROVADA";
  });
  const voos = evento.voosEmitidos >= evento.pessoas.COM_VOO;
  const hotel = evento.semHospedagem || evento.hotel.precisam === 0 || evento.hotel.comReserva >= evento.hotel.precisam;
  return evento.vagas > 0 && evento.vagasSemConfirmar === 0 && aprovadas && voos && evento.comunicada && hotel;
}

export type GestaoDosEventos = {
  eventos: number;
  /** Ids dos eventos de cada indicador, na ordem dos eventos. */
  porRecorte: Record<RecorteDaGestao, string[]>;
};

export function gestaoDosEventos(eventos: readonly EventoDoQuadro[], trilhas: readonly TrilhaDoQuadro[]): GestaoDosEventos {
  const comTrilha = (filtro: (trilha: TrilhaDoQuadro) => boolean) => new Set(trilhas.filter(filtro).map((trilha) => trilha.evento.id));
  // Pendente: alguma trilha que se aplica já liberou e ainda não foi aprovada.
  const pendentes = comTrilha((trilha) => trilha.estado !== "AGUARDANDO_LIBERACAO" && trilha.status !== "APROVADA");
  const atrasados = comTrilha((trilha) => trilha.pendencia?.situacao === "ATRASADO");
  const ids = (filtro: (evento: EventoDoQuadro) => boolean) => eventos.filter(filtro).map((evento) => evento.id);
  return {
    eventos: eventos.length,
    porRecorte: {
      "escala-pendente": ids((evento) => pendentes.has(evento.id)),
      "escala-atrasada": ids((evento) => atrasados.has(evento.id)),
      "logistica-pendente": ids((evento) => evento.pedidosAbertos > 0),
      concluidos: ids(eventoConcluido),
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Cumprimento dos prazos (§9.4): etapas feitas num período, pela data em que foram feitas (não pela data do evento).

export type EtapaRegistrada = {
  trilhaId: string;
  tipo: TipoDaTrilha;
  acao: "ENVIADA_APROVACAO" | "APROVADA" | "DEVOLVIDA";
  /** Dia (São Paulo) em que foi feita. */
  dia: string;
  /** O prazo que valia e se foi cumprido. Nulos na devolução e em registro anterior aos prazos. */
  prazo: string | null;
  noPrazo: boolean | null;
  diasDeAtraso: number | null;
  /** Como a trilha está hoje. */
  statusAtual: StatusDaTrilha;
  /** Quem fez. */
  por: string | null;
  /** O motivo, quando não foi aprovada. */
  motivo: string | null;
  evento: { id: string; codigo: string | null; nome: string; dataInicio: string; dataFim: string; cidade: string | null };
};

export type MedidaDePrazo = { total: number; noPrazo: number; comAtraso: number };

export type CumprimentoDosPrazos = {
  envios: MedidaDePrazo;
  aprovacoes: MedidaDePrazo;
  /** Trilhas que voltaram para correção: as que já foram reenviadas e as que continuam com o time. */
  naoAprovadas: { total: number; reenviadas: number; comOTime: number };
};

/** Uma etapa por trilha: a primeira do período (o reenvio depois de uma correção não conta de novo). */
export function etapasDoPeriodo(etapas: readonly EtapaRegistrada[], acao: EtapaRegistrada["acao"]): EtapaRegistrada[] {
  const porTrilha = new Map<string, EtapaRegistrada>();
  for (const etapa of [...etapas].sort((a, b) => a.dia.localeCompare(b.dia))) {
    if (etapa.acao === acao && !porTrilha.has(etapa.trilhaId)) porTrilha.set(etapa.trilhaId, etapa);
  }
  return [...porTrilha.values()];
}

export function cumprimentoDosPrazos(etapas: readonly EtapaRegistrada[]): CumprimentoDosPrazos {
  const medida = (acao: EtapaRegistrada["acao"]): MedidaDePrazo => {
    const lista = etapasDoPeriodo(etapas, acao);
    return { total: lista.length, noPrazo: lista.filter((etapa) => etapa.noPrazo === true).length, comAtraso: lista.filter((etapa) => etapa.noPrazo === false).length };
  };
  const voltaram = etapasDoPeriodo(etapas, "DEVOLVIDA");
  const comOTime = voltaram.filter((etapa) => etapa.statusAtual === "DEVOLVIDA").length;
  return { envios: medida("ENVIADA_APROVACAO"), aprovacoes: medida("APROVADA"), naoAprovadas: { total: voltaram.length, reenviadas: voltaram.length - comOTime, comOTime } };
}

/** Percentual inteiro; nulo quando não há o que medir ("sem dados", nunca 0% nem 100%). */
export function percentualNoPrazo(medida: MedidaDePrazo): number | null {
  const medidas = medida.noPrazo + medida.comAtraso;
  return medidas > 0 ? Math.round((medida.noPrazo / medidas) * 100) : null;
}
