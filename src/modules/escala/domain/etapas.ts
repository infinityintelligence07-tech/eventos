import type { PendenciaDaTrilha, StatusDaTrilha } from "./trilha";

// A trilha em etapas do evento (docs/07 §4.18, docs/08 §5.1). Decisões do Vitor (01 e 02/12/2026): o evento anda uma
// etapa de cada vez, e a etapa só abre quando a anterior está concluída; o check é automático em Vagas, Voos,
// Comunicação e Logística, e vem do clique de enviar e de aprovar em Escala e Aprovação.
//
// Com gente de avião (decisão de 03/12/2026): a trilha continua numa linha só. A Escala mostra todo mundo, e a Escala
// de avião é a etapa seguinte à Aprovação, onde se preenche o voo de cada pessoa. Ela tem envio, aprovação e prazo
// próprios (mais cedo que os da Escala) e por isso não espera a etapa anterior: abre com as vagas confirmadas. Um voo
// travado na agência não segura a Comunicação.
//
// Nada disto é gravado: a trilha é calculada do que o sistema já guarda (vagas confirmadas, as duas frentes da escala,
// voos emitidos, copys enviadas, hotel reservado). No código, "etapas" é esta trilha; "trilha" (trilha.ts) continua
// sendo a frente com voo ou sem voo da escala.

/** Na ordem da linha. */
export const CHAVES_DAS_ETAPAS = ["VAGAS", "ESCALA", "APROVACAO", "ESCALA_AVIAO", "APROVACAO_AVIAO", "VOOS", "COMUNICACAO", "LOGISTICA"] as const;
export type ChaveDaEtapa = (typeof CHAVES_DAS_ETAPAS)[number];

/** FEITA: com o check. ABERTA: é a vez dela. TRAVADA: espera a etapa anterior. */
export type EstadoDaEtapa = "FEITA" | "ABERTA" | "TRAVADA";

export type ItemDaEtapa = { ok: boolean; texto: string; detalhe: string };

export type EtapaDoEvento = {
  chave: ChaveDaEtapa;
  nome: string;
  /** Posição na linha, começando em 1. */
  numero: number;
  estado: EstadoDaEtapa;
  /** A linha embaixo do nome no passo a passo: "Concluída em 04/01", "Em andamento", "Abre depois de Escala". */
  legenda: string;
  /** A etapa está aberta, mas depende de outra pessoa (a líder, a agência) ou de corrigir algo: muda o destaque. */
  destaque: "NORMAL" | "ATENCAO";
  /** O prazo de envio ou de aprovação desta etapa, enquanto ela está aberta. */
  prazo: Pick<PendenciaDaTrilha, "prazo" | "dias" | "situacao"> | null;
  /** A frente ainda não liberou (AAAA-MM-DD): dá para montar antes, sem prazo correndo. */
  liberaEm: string | null;
  /** A conferência "Para concluir esta etapa". */
  itens: ItemDaEtapa[];
  /** Etapas que precisam estar concluídas antes desta. */
  depoisDe: ChaveDaEtapa[];
};

export type EtapasDoEvento = {
  etapas: EtapaDoEvento[];
  /** Tem a frente do avião (evento fora do polo de casa ou com alguém marcado como Avião). */
  comAviao: boolean;
  /** A etapa em que o evento está: a aberta mais adiantada que depende do time; se só Voos está aberta, é ela. */
  atual: ChaveDaEtapa | null;
  /** As outras etapas abertas ao mesmo tempo (a Escala de avião não espera a Escala; Voos não segura a Comunicação). */
  emParalelo: ChaveDaEtapa[];
  feitas: number;
  concluido: boolean;
};

/** Uma frente da escala (a trilha com voo ou sem voo de trilha.ts), com o que a etapa precisa dela. */
export type FrenteDaEscala = {
  status: StatusDaTrilha;
  pessoas: number;
  liberacao: string;
  liberada: boolean;
  pendencia: PendenciaDaTrilha | null;
  /** O dia do envio e o da aprovação que estão valendo (AAAA-MM-DD). */
  enviadaNoDia: string | null;
  aprovadaNoDia: string | null;
};

export type EntradaDasEtapas = {
  /** Vazio = vagas confirmadas. Senão, o que falta ("Confirme o número de vagas de: Staff."). */
  vagas: { total: number; faltam: string[] };
  /** Nulo = o evento não tem a frente do avião. */
  aviao: (FrenteDaEscala & { semDadosDeVoo: number }) | null;
  local: FrenteDaEscala & { vagasAbertas: number; semDeslocamento: number };
  voos: { deAviao: number; emitidos: number };
  /** Todo mundo da escala já recebeu a copy de escalação. */
  comunicada: boolean;
  hotel: { precisam: number; comReserva: number; naoSeAplica: boolean };
};

export const NOME_DA_ETAPA: Record<ChaveDaEtapa, string> = {
  VAGAS: "Vagas",
  ESCALA_AVIAO: "Escala de avião",
  APROVACAO_AVIAO: "Aprovação do avião",
  VOOS: "Voos",
  ESCALA: "Escala",
  APROVACAO: "Aprovação",
  COMUNICACAO: "Comunicação",
  LOGISTICA: "Logística",
};

const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const plural = (quantos: number, um: string, varios: string) => `${quantos} ${quantos === 1 ? um : varios}`;
const enviada = (status: StatusDaTrilha) => status === "AGUARDANDO_APROVACAO" || status === "APROVADA";

type Rascunho = Pick<EtapaDoEvento, "chave" | "itens" | "depoisDe"> & {
  feita: boolean;
  /**
   * O check vem sozinho do que já está feito (Voos, Comunicação, Logística), e não de um clique: só vale com as etapas
   * anteriores concluídas. Sem isso, um evento em que ninguém precisa de hotel nasceria com a Logística concluída.
   */
  automatica?: boolean;
  /** A legenda quando a etapa está feita e quando está aberta. */
  seFeita: string;
  seAberta: string;
  destaque?: EtapaDoEvento["destaque"];
  prazo?: EtapaDoEvento["prazo"];
  liberaEm?: string | null;
};

function prazoDa(frente: FrenteDaEscala, etapa: "ENVIO" | "APROVACAO"): EtapaDoEvento["prazo"] {
  const pendencia = frente.pendencia;
  return pendencia?.etapa === etapa ? { prazo: pendencia.prazo, dias: pendencia.dias, situacao: pendencia.situacao } : null;
}

function escalaDaFrente(chave: "ESCALA_AVIAO" | "ESCALA", frente: FrenteDaEscala, itens: ItemDaEtapa[]): Rascunho {
  const naoAprovada = frente.status === "DEVOLVIDA";
  return {
    chave,
    depoisDe: ["VAGAS"],
    feita: enviada(frente.status),
    seFeita: frente.enviadaNoDia ? `Concluída em ${diaCurto(frente.enviadaNoDia)}` : "Concluída",
    seAberta: naoAprovada ? "Não aprovada: ajustar" : frente.pessoas > 0 ? "Em andamento" : frente.liberada ? "A montar" : `Libera em ${diaCurto(frente.liberacao)}`,
    destaque: naoAprovada ? "ATENCAO" : "NORMAL",
    prazo: prazoDa(frente, "ENVIO"),
    liberaEm: frente.liberada ? null : frente.liberacao,
    itens,
  };
}

function aprovacaoDaFrente(chave: "APROVACAO_AVIAO" | "APROVACAO", escala: "ESCALA_AVIAO" | "ESCALA", frente: FrenteDaEscala): Rascunho {
  return {
    chave,
    depoisDe: [escala],
    feita: frente.status === "APROVADA",
    seFeita: frente.aprovadaNoDia ? `Aprovada em ${diaCurto(frente.aprovadaNoDia)}` : "Aprovada",
    seAberta: "Com a líder",
    prazo: prazoDa(frente, "APROVACAO"),
    itens: [{ ok: frente.status === "APROVADA", texto: "Aprovação da líder", detalhe: frente.status === "APROVADA" ? "Aprovada." : "Esperando a decisão da líder." }],
  };
}

/** Monta a trilha do evento. A ordem das etapas é a da linha: Vagas, Escala e Aprovação, o avião e o que vem depois. */
export function etapasDoEvento(entrada: EntradaDasEtapas): EtapasDoEvento {
  const { vagas, aviao, local, voos, hotel } = entrada;
  const rascunhos: Rascunho[] = [];
  const deAviao = aviao?.pessoas ?? 0;

  rascunhos.push({
    chave: "VAGAS",
    depoisDe: [],
    feita: vagas.faltam.length === 0,
    seFeita: "Concluída",
    seAberta: vagas.total === 0 ? "A definir" : "Falta confirmar",
    itens:
      vagas.faltam.length === 0
        ? [{ ok: true, texto: "Número de vagas confirmado", detalhe: `${plural(vagas.total, "vaga confirmada", "vagas confirmadas")}.` }]
        : vagas.faltam.map((motivo) => ({ ok: false, texto: "Número de vagas confirmado", detalhe: motivo })),
  });

  rascunhos.push(
    escalaDaFrente("ESCALA", local, [
      // A tela mostra todo mundo, mas o que esta etapa envia para a líder é quem não vai de avião.
      {
        ok: local.pessoas > 0,
        texto: "Tem gente na escala",
        detalhe:
          local.pessoas > 0
            ? `${plural(local.pessoas + deAviao, "pessoa", "pessoas")}${deAviao > 0 ? `, ${deAviao} de avião` : ""}.`
            : deAviao > 0
              ? `Só quem vai de avião até agora (${deAviao}). Adicione quem não vai de avião para enviar.`
              : "Ninguém na escala ainda.",
      },
      // Vaga aberta e pessoa sem deslocamento não impedem o envio: a líder vê os dois avisos (decisão de 02/12/2026).
      { ok: true, texto: "Vagas abertas", detalhe: local.vagasAbertas === 0 ? "Nenhuma vaga aberta." : `${plural(local.vagasAbertas, "vaga aberta", "vagas abertas")}: não impede o envio, a líder vê o aviso.` },
      {
        ok: true,
        texto: "Deslocamento de todos",
        detalhe: local.semDeslocamento === 0 ? "Todos com deslocamento definido." : `${plural(local.semDeslocamento, "pessoa", "pessoas")} sem deslocamento: não impede o envio, a líder vê o aviso.`,
      },
    ]),
    aprovacaoDaFrente("APROVACAO", "ESCALA", local),
  );

  if (aviao) {
    rascunhos.push(
      escalaDaFrente("ESCALA_AVIAO", aviao, [
        { ok: aviao.pessoas > 0, texto: "Quem vai de avião está na escala", detalhe: aviao.pessoas > 0 ? `${plural(aviao.pessoas, "pessoa", "pessoas")} de avião.` : "Ninguém marcado como Avião na Escala ainda." },
        {
          ok: aviao.pessoas > 0 && aviao.semDadosDeVoo === 0,
          texto: "Voo de todos preenchido",
          detalhe: aviao.pessoas === 0 ? "Depende de ter alguém de avião." : aviao.semDadosDeVoo === 0 ? "Tudo preenchido." : `Falta o voo de ${plural(aviao.semDadosDeVoo, "pessoa", "pessoas")}.`,
        },
      ]),
      aprovacaoDaFrente("APROVACAO_AVIAO", "ESCALA_AVIAO", aviao),
      {
        chave: "VOOS",
        automatica: true,
        depoisDe: ["APROVACAO_AVIAO"],
        feita: voos.deAviao > 0 && voos.emitidos >= voos.deAviao,
        seFeita: "Concluída",
        seAberta: `${voos.emitidos} de ${voos.deAviao} emitidos`,
        // Quem age é a agência: a etapa aberta não segura a Comunicação.
        destaque: "ATENCAO",
        itens: [{ ok: voos.deAviao > 0 && voos.emitidos >= voos.deAviao, texto: "Todos os voos emitidos", detalhe: `${voos.emitidos} de ${voos.deAviao} com o voo emitido pela agência.` }],
      },
    );
  }

  rascunhos.push(
    {
      chave: "COMUNICACAO",
      automatica: true,
      depoisDe: aviao ? ["APROVACAO_AVIAO", "APROVACAO"] : ["APROVACAO"],
      feita: entrada.comunicada,
      seFeita: "Concluída",
      seAberta: "Copys a enviar",
      itens: [{ ok: entrada.comunicada, texto: "Copy de escalação enviada para todos", detalhe: entrada.comunicada ? "Todo mundo da escala recebeu." : "Falta enviar para alguém da escala." }],
    },
    {
      chave: "LOGISTICA",
      automatica: true,
      depoisDe: ["COMUNICACAO"],
      feita: hotel.naoSeAplica || hotel.comReserva >= hotel.precisam,
      seFeita: "Concluída",
      seAberta: `Hotel: ${hotel.comReserva} de ${hotel.precisam}`,
      destaque: "ATENCAO",
      itens: [
        {
          ok: hotel.naoSeAplica || hotel.comReserva >= hotel.precisam,
          texto: "Hotel reservado para quem precisa",
          detalhe: hotel.naoSeAplica ? "Ninguém precisa de hotel neste evento." : `${hotel.comReserva} de ${plural(hotel.precisam, "pessoa", "pessoas")} com reserva registrada pela agência.`,
        },
      ],
    },
  );

  // O que foi enviado ou aprovado continua com o check mesmo que uma etapa anterior volte a ficar aberta (alguém mudou
  // o número de vagas depois). Travada é só a que ainda não foi feita e espera outra. As anteriores vêm antes na lista.
  const feita = new Map<ChaveDaEtapa, boolean>();
  const etapas = rascunhos.map((rascunho, indice): EtapaDoEvento => {
    const faltam = rascunho.depoisDe.filter((chave) => !feita.get(chave));
    const comCheck = rascunho.feita && (!rascunho.automatica || faltam.length === 0);
    feita.set(rascunho.chave, comCheck);
    const estado: EstadoDaEtapa = comCheck ? "FEITA" : faltam.length === 0 ? "ABERTA" : "TRAVADA";
    const legenda =
      estado === "FEITA"
        ? rascunho.seFeita
        : estado === "ABERTA"
          ? rascunho.seAberta
          : rascunho.depoisDe.length > 1
            ? "Abre com as duas aprovações"
            : `Abre depois de ${NOME_DA_ETAPA[rascunho.depoisDe[0]!]}`;
    return {
      chave: rascunho.chave,
      nome: NOME_DA_ETAPA[rascunho.chave],
      numero: indice + 1,
      estado,
      legenda,
      destaque: estado === "ABERTA" ? (rascunho.destaque ?? "NORMAL") : "NORMAL",
      prazo: estado === "ABERTA" ? (rascunho.prazo ?? null) : null,
      liberaEm: estado === "ABERTA" ? (rascunho.liberaEm ?? null) : null,
      itens: rascunho.itens,
      depoisDe: rascunho.depoisDe,
    };
  });

  const abertas = etapas.filter((etapa) => etapa.estado === "ABERTA");
  // A etapa do time vem antes da que depende da agência: é nela que há algo a fazer agora.
  // Entre as do time: a que já liberou antes da que ainda não, e depois o prazo mais apertado (o do avião vence antes).
  const doTime = abertas
    .filter((etapa) => etapa.chave !== "VOOS")
    .sort(
      (a, b) =>
        Number(a.liberaEm !== null) - Number(b.liberaEm !== null) ||
        (a.prazo?.dias ?? Infinity) - (b.prazo?.dias ?? Infinity) ||
        // Nenhuma liberou ainda: a que libera primeiro (a do avião), e não a que vem antes na linha.
        (a.liberaEm ?? "").localeCompare(b.liberaEm ?? "") ||
        a.numero - b.numero,
    );
  const atual = (doTime[0] ?? abertas[0])?.chave ?? null;
  const feitas = etapas.filter((etapa) => etapa.estado === "FEITA").length;
  return {
    etapas,
    comAviao: aviao !== null,
    atual,
    emParalelo: abertas.filter((etapa) => etapa.chave !== atual).map((etapa) => etapa.chave),
    feitas,
    concluido: feitas === etapas.length,
  };
}

/** A etapa aceita trabalho agora? Feita ou aberta: sim (a feita pode ser corrigida pelos caminhos de sempre). */
export function etapaAberta(etapas: EtapasDoEvento, chave: ChaveDaEtapa): boolean {
  const etapa = etapas.etapas.find((item) => item.chave === chave);
  return etapa !== undefined && etapa.estado !== "TRAVADA";
}
