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
};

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
const PESSOAS_POR_ESCALA = 6;
const LIMITE_DE_PEDIDOS = 33;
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
  convocacaoId: string;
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
  return new Date(instante.getTime() - dias * 24 * 60 * 60 * 1000).toISOString();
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

function pessoaDaEscala(escalaId: string, pessoas: readonly string[], k: number): string | null {
  if (k > pessoas.length) return null;
  const ordenadas = [...pessoas].sort((a, b) => md5(escalaId + a).localeCompare(md5(escalaId + b)) || a.localeCompare(b));
  return ordenadas[k - 1] ?? null;
}

function hotelDoEvento(eventoId: string, hoteis: readonly string[]): string | null {
  if (hoteis.length === 0) return null;
  return [...hoteis].sort((a, b) => md5(eventoId + a).localeCompare(md5(eventoId + b)) || a.localeCompare(b))[0] ?? null;
}

/** Monta as linhas a inserir. Datas relativas a `agora` e aos instantes do evento, no calendário de São Paulo. */
export function montarPlano(entrada: { alvos: readonly AlvoDoSeed[]; pessoas: readonly string[]; hoteis: readonly string[]; modeloId: string | null; agora: Date }): PlanoDoSeed {
  const convocacoes: ConvocacaoPlano[] = [];
  for (const alvo of entrada.alvos) {
    if (alvo.rk > LIMITE_DE_ESCALAS) continue;
    for (let k = 1; k <= PESSOAS_POR_ESCALA; k += 1) {
      const pessoaId = pessoaDaEscala(alvo.escalaId, entrada.pessoas, k);
      if (!pessoaId) continue;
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
    }
  }

  const deVoo = convocacoes
    .filter((c) => c.status === "ACEITA" && c.k % 4 === 0)
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, LIMITE_DE_PEDIDOS);
  const pedidos: PedidoPlano[] = deVoo.map((c, indice) => {
    const n = indice + 1;
    return {
      id: idDemo(`pedido:${c.id}`),
      referencia: `SDC-9${String(n).padStart(5, "0")}`,
      eventoId: c.eventoId,
      pessoaId: c.pessoaId,
      convocacaoId: c.id,
      inicio: c.inicio,
      estado: ESTADOS_DE_VOO[n % ESTADOS_DE_VOO.length]!,
      n,
    };
  });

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

  const vistos = new Set<string>();
  const voosPrevistos: VooPrevistoPlano[] = [];
  for (const c of [...convocacoes].sort((a, b) => a.eventoId.localeCompare(b.eventoId) || a.pessoaId.localeCompare(b.pessoaId))) {
    if (c.fase === "PASSADO" || c.k % 4 !== 0 || (c.status !== "ACEITA" && c.status !== "CONVIDADA")) continue;
    const chave = `${c.eventoId}:${c.pessoaId}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const ida = somarDias(dataEmSaoPaulo(c.inicio), -1);
    const volta = somarDias(dataEmSaoPaulo(c.fim), 1);
    voosPrevistos.push({ eventoId: c.eventoId, pessoaId: c.pessoaId, dataIda: ida, dataVolta: volta < ida ? ida : volta });
    if (voosPrevistos.length >= LIMITE_DE_VOOS_PREVISTOS) break;
  }

  const porEvento = new Map<string, AlvoDoSeed>();
  for (const alvo of [...entrada.alvos].sort((a, b) => a.eventoId.localeCompare(b.eventoId) || a.rk - b.rk)) {
    if (!porEvento.has(alvo.eventoId)) porEvento.set(alvo.eventoId, alvo);
  }
  const hospedagens: HospedagemPlano[] = [];
  const quartos: QuartoPlano[] = [];
  for (const alvo of [...porEvento.values()].sort((a, b) => a.eventoId.localeCompare(b.eventoId)).slice(0, LIMITE_DE_HOSPEDAGENS)) {
    const hotelId = hotelDoEvento(alvo.eventoId, entrada.hoteis);
    if (!hotelId) continue;
    const id = idDemo(`hosp:${alvo.eventoId}`);
    const checkIn = somarDias(dataEmSaoPaulo(alvo.inicio), -1);
    const checkOutBase = somarDias(dataEmSaoPaulo(alvo.fim), 1);
    const checkOut = checkOutBase > checkIn ? checkOutBase : somarDias(checkIn, 1);
    hospedagens.push({ id, eventoId: alvo.eventoId, hotelId, checkIn, checkOut });
    for (let q = 1; q <= 3; q += 1) quartos.push({ id: idDemo(`quarto:${alvo.eventoId}:${q}`), hospedagemId: id, nome: `Q${q}` });
  }
  const eventosComHotel = new Set(hospedagens.map((h) => h.eventoId));
  const ocupantes: OcupantePlano[] = [];
  const aceitasPorEvento = new Map<string, ConvocacaoPlano[]>();
  for (const c of convocacoes) {
    if (c.status !== "ACEITA" || !eventosComHotel.has(c.eventoId)) continue;
    const lista = aceitasPorEvento.get(c.eventoId) ?? [];
    lista.push(c);
    aceitasPorEvento.set(c.eventoId, lista);
  }
  for (const [eventoId, lista] of aceitasPorEvento) {
    const hosp = hospedagens.find((h) => h.eventoId === eventoId)!;
    const pessoasVistas = new Set<string>();
    const unicas = lista.filter((c) => (pessoasVistas.has(c.pessoaId) ? false : (pessoasVistas.add(c.pessoaId), true)));
    unicas.sort((a, b) => a.pessoaId.localeCompare(b.pessoaId));
    unicas.forEach((c, indice) => {
      const numero = 1 + ((indice + 1) % 3);
      ocupantes.push({
        quartoId: idDemo(`quarto:${eventoId}:${numero}`),
        eventoId,
        pessoaId: c.pessoaId,
        checkIn: hosp.checkIn,
        checkOut: hosp.checkOut,
      });
    });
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
