import { createHash } from "node:crypto";

import { idDemo } from "./ids";

export type FaseDoAlvo = "PASSADO" | "CORRENTE" | "FUTURO";

export type AlvoDoSeed = {
  eventoId: string;
  escalaId: string;
  inicio: Date;
  fim: Date;
  rk: number;
  fase: FaseDoAlvo;
  /** Vagas da escala (quantidade_vagas). A cota de convocação não passa disto. */
  vagas: number;
};

/** Evento na janela, não cancelado, sem exigir escala. Pedido, voo e hotel nascem daqui. */
export type EventoLivre = {
  eventoId: string;
  inicio: Date;
  fim: Date;
  status: string;
  fase: FaseDoAlvo;
};

export type ParOcupado = { escalaId: string; pessoaId: string };

export type EstadoDeVoo = {
  situacao: "PEDIDO" | "EMITIDO" | "ALTERADO" | "CANCELADO";
  aprovado: boolean;
  andamento: "EM_ANDAMENTO" | "IMPEDIDO" | null;
  revisar: "SAIU_DA_ESCALA" | "DEIXOU_DE_VOAR" | "DATA_DO_EVENTO_MUDOU" | "EVENTO_CANCELADO" | null;
};

/** As 11 combinações de situação, andamento e revisão. A ordem é o índice `n % 11`. */
export const ESTADOS_DE_VOO: readonly EstadoDeVoo[] = [
  { situacao: "PEDIDO", aprovado: false, andamento: null, revisar: null },
  { situacao: "PEDIDO", aprovado: false, andamento: "EM_ANDAMENTO", revisar: null },
  { situacao: "PEDIDO", aprovado: false, andamento: "IMPEDIDO", revisar: null },
  { situacao: "EMITIDO", aprovado: false, andamento: null, revisar: null },
  { situacao: "EMITIDO", aprovado: true, andamento: null, revisar: null },
  { situacao: "ALTERADO", aprovado: false, andamento: null, revisar: null },
  { situacao: "CANCELADO", aprovado: false, andamento: null, revisar: null },
  { situacao: "PEDIDO", aprovado: false, andamento: null, revisar: "SAIU_DA_ESCALA" },
  { situacao: "EMITIDO", aprovado: false, andamento: null, revisar: "DEIXOU_DE_VOAR" },
  { situacao: "PEDIDO", aprovado: false, andamento: null, revisar: "DATA_DO_EVENTO_MUDOU" },
  { situacao: "PEDIDO", aprovado: false, andamento: null, revisar: "EVENTO_CANCELADO" },
];

const STATUS_PASSADO = ["ACEITA", "ACEITA", "ACEITA", "RECUSADA", "ACEITA", "CANCELADA"] as const;
const STATUS_ATUAL = ["SUGERIDA", "CONVIDADA", "ACEITA", "RECUSADA", "CONVIDADA", "ACEITA"] as const;
const STATUS_MENSAGEM = ["GERADA", "ENVIADA", "ENVIADA", "DESATUALIZADA", "FALHOU"] as const;
const STATUS_TRILHA_ABERTA = ["EM_MONTAGEM", "AGUARDANDO_APROVACAO", "DEVOLVIDA"] as const;

const LIMITE_DE_ESCALAS = 100;
/** Teto de convocações da demo. A cota por escala é min(vagas, ceil(deste teto / nº de escalas)). */
const COTA_DE_CONVOCACOES = 240;
const LIMITE_DE_PEDIDOS = 30;
/** O histórico real da base começa em setembro de 2026. Datas de negócio não ficam antes disso. */
const PISO_DO_HISTORICO = new Date("2026-09-01T03:00:00.000Z");
const CAPACIDADE_DO_QUARTO = 2;
const OCUPANTES_POR_HOSPEDAGEM = 4;
const LIMITE_DE_VOOS_PREVISTOS = 12;
const LIMITE_DE_HOSPEDAGENS = 6;
const LIMITE_DE_TRILHAS = 40;

export type ConvocacaoPlano = {
  id: string;
  escalaId: string;
  eventoId: string;
  pessoaId: string;
  inicio: Date;
  fim: Date;
  fase: FaseDoAlvo;
  k: number;
  status: string;
  deslocamento: "VOO" | "CARRO_PROPRIO" | null;
  respondidaEm: string | null;
  convidadaEm: string | null;
};

export type PedidoPlano = {
  id: string;
  referencia: string;
  eventoId: string;
  pessoaId: string;
  convocacaoId: string | null;
  solicitadoEm: string;
  inicio: Date;
  estado: EstadoDeVoo;
  n: number;
};

export type TrechoPlano = {
  id: string;
  pedidoId: string;
  sentido: "IDA" | "VOLTA";
  inicio: Date;
  numeroVoo: string;
  localizador: string;
};

export type VooPrevistoPlano = {
  eventoId: string;
  pessoaId: string;
  dataIda: string;
  dataVolta: string;
};

export type HospedagemPlano = {
  id: string;
  eventoId: string;
  hotelId: string;
  checkIn: string;
  checkOut: string;
};

export type QuartoPlano = { id: string; hospedagemId: string; nome: string };
export type OcupantePlano = { quartoId: string; eventoId: string; pessoaId: string; checkIn: string; checkOut: string };
export type TrilhaPlano = { id: string; eventoId: string; tipo: "COM_VOO" | "SEM_VOO"; status: string; aprovadaEm: string | null };
export type MensagemPlano = { id: string; convocacaoId: string; modeloId: string; status: string; canal: "COPIADO" | null; enviadaEm: string | null; inicio: Date };

export type PlanoDoSeed = {
  convocacoes: ConvocacaoPlano[];
  pedidos: PedidoPlano[];
  trechos: TrechoPlano[];
  voosPrevistos: VooPrevistoPlano[];
  hospedagens: HospedagemPlano[];
  quartos: QuartoPlano[];
  ocupantes: OcupantePlano[];
  trilhas: TrilhaPlano[];
  mensagens: MensagemPlano[];
};

function md5(texto: string): string {
  return createHash("md5").update(texto).digest("hex");
}

function menos(instante: Date, dias: number): string {
  return clamparNoHistorico(new Date(instante.getTime() - dias * 24 * 60 * 60 * 1000));
}

/** Idempotência: o mesmo conjunto de alvos gera os mesmos ids. A janela anda com now(), então o conjunto muda com o calendário. */
export function clamparNoHistorico(instante: Date): string {
  return new Date(Math.max(instante.getTime(), PISO_DO_HISTORICO.getTime())).toISOString();
}

function estadoAberto(estado: EstadoDeVoo): boolean {
  return estado.situacao !== "EMITIDO" && estado.situacao !== "CANCELADO" && estado.situacao !== "ALTERADO";
}

function dataEmSaoPaulo(instante: Date): string {
  return instante.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

function somarDias(dataIso: string, dias: number): string {
  const [ano, mes, dia] = dataIso.split("-").map(Number);
  const utc = new Date(Date.UTC(ano!, (mes ?? 1) - 1, (dia ?? 1) + dias));
  return utc.toISOString().slice(0, 10);
}

function statusDaConvocacao(fase: FaseDoAlvo, k: number): string {
  const indice = k % 6;
  switch (fase) {
    case "PASSADO":
      return STATUS_PASSADO[indice]!;
    case "CORRENTE":
    case "FUTURO":
      return STATUS_ATUAL[indice]!;
    default: {
      const nunca: never = fase;
      return nunca;
    }
  }
}

function ordenarPessoas(escalaId: string, pessoas: readonly string[]): string[] {
  return [...pessoas].sort((a, b) => md5(escalaId + a).localeCompare(md5(escalaId + b)) || a.localeCompare(b));
}

function hotelDoEvento(eventoId: string, hoteis: readonly string[]): string | null {
  if (hoteis.length === 0) return null;
  return [...hoteis].sort((a, b) => md5(eventoId + a).localeCompare(md5(eventoId + b)) || a.localeCompare(b))[0] ?? null;
}

/**
 * Monta as linhas a inserir. Datas relativas a `agora` e aos instantes do evento, no calendário de São Paulo.
 * A idempotência vale para o mesmo conjunto de alvos: a janela é relativa a now(), então o conjunto muda com o calendário.
 */
export function montarPlano(entrada: {
  alvos: readonly AlvoDoSeed[];
  eventosLivres: readonly EventoLivre[];
  paresOcupados: readonly ParOcupado[];
  pessoas: readonly string[];
  hoteis: readonly string[];
  modeloId: string | null;
  agora: Date;
}): PlanoDoSeed {
  const escalas = entrada.alvos.filter((alvo) => alvo.rk <= LIMITE_DE_ESCALAS);
  const cotaPorEscala = escalas.length === 0 ? 0 : Math.ceil(COTA_DE_CONVOCACOES / escalas.length);
  const ocupados = new Set(entrada.paresOcupados.map((par) => `${par.escalaId}:${par.pessoaId}`));
  const convocacoes: ConvocacaoPlano[] = [];
  let restantes = COTA_DE_CONVOCACOES;
  for (const alvo of escalas) {
    const cota = Math.min(Math.max(alvo.vagas, 0), cotaPorEscala, restantes);
    const pessoas = ordenarPessoas(alvo.escalaId, entrada.pessoas).filter((pessoaId) => !ocupados.has(`${alvo.escalaId}:${pessoaId}`));
    const escolhidas = pessoas.slice(0, cota);
    restantes -= escolhidas.length;
    escolhidas.forEach((pessoaId, indice) => {
      const k = indice + 1;
      const status = statusDaConvocacao(alvo.fase, k);
      const base = new Date(Math.min(entrada.agora.getTime(), alvo.inicio.getTime()));
      convocacoes.push({
        id: idDemo(`conv:${alvo.escalaId}:${pessoaId}`),
        escalaId: alvo.escalaId,
        eventoId: alvo.eventoId,
        pessoaId,
        inicio: alvo.inicio,
        fim: alvo.fim,
        fase: alvo.fase,
        k,
        status,
        deslocamento: k % 4 === 0 ? "VOO" : k % 4 === 1 ? "CARRO_PROPRIO" : null,
        respondidaEm: status === "ACEITA" || status === "RECUSADA" ? menos(base, 15) : null,
        convidadaEm: status === "SUGERIDA" ? null : menos(base, 20),
      });
    });
  }

  const convPorPar = new Map(convocacoes.map((c) => [`${c.eventoId}:${c.pessoaId}`, c.id]));
  const abertos = entrada.eventosLivres.filter((evento) => evento.fim.getTime() >= entrada.agora.getTime() && evento.status !== "CONCLUIDO");
  const pedidos: PedidoPlano[] = [];
  const paresDePedido = new Set<string>();
  let cursor = 0;
  while (pedidos.length < LIMITE_DE_PEDIDOS && cursor < entrada.eventosLivres.length * Math.max(entrada.pessoas.length, 1) * 4) {
    const estado = ESTADOS_DE_VOO[pedidos.length % ESTADOS_DE_VOO.length]!;
    const lista = estadoAberto(estado) ? abertos : entrada.eventosLivres;
    const evento = lista.length === 0 ? null : lista[cursor % lista.length];
    const pessoaId = entrada.pessoas.length === 0 ? null : entrada.pessoas[cursor % entrada.pessoas.length];
    cursor += 1;
    if (!evento || !pessoaId) break;
    const chave = `${evento.eventoId}:${pessoaId}`;
    if (paresDePedido.has(chave)) continue;
    paresDePedido.add(chave);
    const n = pedidos.length + 1;
    pedidos.push({
      id: idDemo(`pedido:${evento.eventoId}:${pessoaId}`),
      referencia: `SDC-9${String(n).padStart(5, "0")}`,
      eventoId: evento.eventoId,
      pessoaId,
      convocacaoId: convPorPar.get(chave) ?? null,
      inicio: evento.inicio,
      solicitadoEm: menos(evento.inicio, 30),
      estado,
      n,
    });
  }

  const trechos: TrechoPlano[] = [];
  for (const pedido of pedidos) {
    if (pedido.estado.situacao !== "EMITIDO" && pedido.estado.situacao !== "ALTERADO") continue;
    for (const sentido of ["IDA", "VOLTA"] as const) {
      trechos.push({
        id: idDemo(`trecho:${pedido.id}:${sentido}`),
        pedidoId: pedido.id,
        sentido,
        inicio: pedido.inicio,
        numeroVoo: `ZZ${1000 + (pedido.n % 9000)}`,
        localizador: `Z${String(pedido.n).padStart(5, "0")}`,
      });
    }
  }

  const voosPrevistos: VooPrevistoPlano[] = [];
  const vistosVoos = new Set<string>();
  for (const evento of entrada.eventosLivres.filter((item) => item.fase !== "PASSADO")) {
    for (const pessoaId of entrada.pessoas) {
      const chave = `${evento.eventoId}:${pessoaId}`;
      if (vistosVoos.has(chave)) continue;
      vistosVoos.add(chave);
      const ida = somarDias(dataEmSaoPaulo(evento.inicio), -1);
      const volta = somarDias(dataEmSaoPaulo(evento.fim), 1);
      voosPrevistos.push({ eventoId: evento.eventoId, pessoaId, dataIda: ida, dataVolta: volta < ida ? ida : volta });
      if (voosPrevistos.length >= LIMITE_DE_VOOS_PREVISTOS) break;
    }
    if (voosPrevistos.length >= LIMITE_DE_VOOS_PREVISTOS) break;
  }

  const hospedagens: HospedagemPlano[] = [];
  const quartos: QuartoPlano[] = [];
  for (const evento of [...entrada.eventosLivres].sort((a, b) => a.eventoId.localeCompare(b.eventoId)).slice(0, LIMITE_DE_HOSPEDAGENS)) {
    const hotelId = hotelDoEvento(evento.eventoId, entrada.hoteis);
    if (!hotelId) continue;
    const id = idDemo(`hosp:${evento.eventoId}`);
    const checkIn = somarDias(dataEmSaoPaulo(evento.inicio), -1);
    const checkOutBase = somarDias(dataEmSaoPaulo(evento.fim), 1);
    const checkOut = checkOutBase > checkIn ? checkOutBase : somarDias(checkIn, 1);
    hospedagens.push({ id, eventoId: evento.eventoId, hotelId, checkIn, checkOut });
    for (let q = 1; q <= 3; q += 1) quartos.push({ id: idDemo(`quarto:${evento.eventoId}:${q}`), hospedagemId: id, nome: `Q${q}` });
  }

  const ocupantes: OcupantePlano[] = [];
  for (const hosp of hospedagens) {
    entrada.pessoas.slice(0, OCUPANTES_POR_HOSPEDAGEM).forEach((pessoaId, indice) => {
      const numero = Math.floor(indice / CAPACIDADE_DO_QUARTO) + 1;
      ocupantes.push({
        quartoId: idDemo(`quarto:${hosp.eventoId}:${numero}`),
        eventoId: hosp.eventoId,
        pessoaId,
        checkIn: hosp.checkIn,
        checkOut: hosp.checkOut,
      });
    });
  }

  const porEvento = new Map<string, AlvoDoSeed>();
  for (const alvo of [...escalas].sort((a, b) => a.eventoId.localeCompare(b.eventoId) || a.rk - b.rk)) {
    if (!porEvento.has(alvo.eventoId)) porEvento.set(alvo.eventoId, alvo);
  }
  const trilhas: TrilhaPlano[] = [];
  for (const alvo of [...porEvento.values()].sort((a, b) => a.eventoId.localeCompare(b.eventoId))) {
    if (alvo.rk > LIMITE_DE_TRILHAS) continue;
    const tipo = alvo.rk % 2 === 0 ? "COM_VOO" : "SEM_VOO";
    const status = alvo.fase === "PASSADO" ? "APROVADA" : STATUS_TRILHA_ABERTA[alvo.rk % 3]!;
    trilhas.push({
      id: idDemo(`trilha:${alvo.eventoId}`),
      eventoId: alvo.eventoId,
      tipo,
      status,
      aprovadaEm: status === "APROVADA" ? menos(alvo.inicio, 10) : null,
    });
  }

  const mensagens: MensagemPlano[] = [];
  if (entrada.modeloId) {
    for (const c of convocacoes) {
      if (c.status === "SUGERIDA" || c.k % 3 === 1) continue;
      const status = STATUS_MENSAGEM[c.k % 5]!;
      const base = new Date(Math.min(entrada.agora.getTime(), c.inicio.getTime()));
      mensagens.push({
        id: idDemo(`msg:${c.id}`),
        convocacaoId: c.id,
        modeloId: entrada.modeloId,
        status,
        canal: status === "ENVIADA" ? "COPIADO" : null,
        enviadaEm: status === "ENVIADA" ? menos(base, 14) : null,
        inicio: c.inicio,
      });
    }
  }

  return { convocacoes, pedidos, trechos, voosPrevistos, hospedagens, quartos, ocupantes, trilhas, mensagens };
}

