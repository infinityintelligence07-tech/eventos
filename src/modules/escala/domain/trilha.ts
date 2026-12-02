import type { StatusEscala } from "./convite";

// Trilhas da escala (docs/07 §4.9). O evento tem até duas, cada uma com os seus prazos:
//   COM_VOO: quem vai de avião. Libera em D-100, o operacional envia até D-95 e a líder aprova até D-90.
//   SEM_VOO: os demais.        Libera em D-40,  o operacional envia até D-37 e a líder aprova até D-35.
// Os dias vêm de eventos.configuracao e chegam aqui por parâmetro; sem valor (ou com valor inválido) vale o padrão.
// Os marcos são sempre contados do começo do evento, em dias corridos: atraso numa etapa não empurra a seguinte, e a
// devolução não reinicia o prazo. Masterclass não tem trilha (não passa por aprovação).

export const TIPOS_DE_TRILHA = ["COM_VOO", "SEM_VOO"] as const;
export type TipoDaTrilha = (typeof TIPOS_DE_TRILHA)[number];

/** Valores do CHECK trilha_escala_status_check. Trilha sem linha no banco está EM_MONTAGEM. */
export type StatusDaTrilha = "EM_MONTAGEM" | "AGUARDANDO_APROVACAO" | "DEVOLVIDA" | "APROVADA";

/** Dias antes do começo do evento. */
export type MarcosEmDias = { liberacao: number; envio: number; aprovacao: number };

export type PrazosDasTrilhas = {
  marcos: Record<TipoDaTrilha, MarcosEmDias>;
  /** Faltando até este número de dias para o prazo, a etapa entra em atenção. */
  diasDeAtencao: number;
};

export const PRAZOS_PADRAO: PrazosDasTrilhas = {
  marcos: {
    COM_VOO: { liberacao: 100, envio: 95, aprovacao: 90 },
    SEM_VOO: { liberacao: 40, envio: 37, aprovacao: 35 },
  },
  diasDeAtencao: 2,
};

const DIAS_MAXIMOS = 365;
const DIAS_DE_ATENCAO_MAXIMO = 30;

/** Chaves em eventos.configuracao. */
export const CHAVES_DOS_MARCOS: Record<TipoDaTrilha, Record<keyof MarcosEmDias, string>> = {
  COM_VOO: { liberacao: "prazo_com_voo_liberacao", envio: "prazo_com_voo_envio", aprovacao: "prazo_com_voo_aprovacao" },
  SEM_VOO: { liberacao: "prazo_sem_voo_liberacao", envio: "prazo_sem_voo_envio", aprovacao: "prazo_sem_voo_aprovacao" },
};
export const CHAVE_DIAS_DE_ATENCAO = "prazo_dias_de_atencao";

export const CHAVES_DE_PRAZO: readonly string[] = [
  ...TIPOS_DE_TRILHA.flatMap((tipo) => Object.values(CHAVES_DOS_MARCOS[tipo])),
  CHAVE_DIAS_DE_ATENCAO,
];

function inteiro(valor: string | null | undefined, maximo: number): number | null {
  if (!valor || !/^\d{1,3}$/.test(valor.trim())) return null;
  const numero = Number(valor.trim());
  return numero <= maximo ? numero : null;
}

/**
 * Valores guardados na configuração (texto) → prazos. Os três marcos de uma trilha valem juntos: se faltar um, ou se
 * não estiverem em ordem (liberação antes do envio, envio antes da aprovação), a trilha inteira fica com o padrão.
 */
export function prazosConfigurados(valores: ReadonlyMap<string, string | null>): PrazosDasTrilhas {
  const marcosDe = (tipo: TipoDaTrilha): MarcosEmDias => {
    const chaves = CHAVES_DOS_MARCOS[tipo];
    const liberacao = inteiro(valores.get(chaves.liberacao), DIAS_MAXIMOS);
    const envio = inteiro(valores.get(chaves.envio), DIAS_MAXIMOS);
    const aprovacao = inteiro(valores.get(chaves.aprovacao), DIAS_MAXIMOS);
    if (liberacao === null || envio === null || aprovacao === null) return PRAZOS_PADRAO.marcos[tipo];
    return liberacao > envio && envio > aprovacao ? { liberacao, envio, aprovacao } : PRAZOS_PADRAO.marcos[tipo];
  };
  return {
    marcos: { COM_VOO: marcosDe("COM_VOO"), SEM_VOO: marcosDe("SEM_VOO") },
    diasDeAtencao: inteiro(valores.get(CHAVE_DIAS_DE_ATENCAO), DIAS_DE_ATENCAO_MAXIMO) ?? PRAZOS_PADRAO.diasDeAtencao,
  };
}

const UM_DIA_MS = 24 * 60 * 60 * 1000;
const emUtc = (data: string) => Date.parse(`${data}T00:00:00Z`);
const menosDias = (data: string, dias: number) => new Date(emUtc(data) - dias * UM_DIA_MS).toISOString().slice(0, 10);
/** Dias de `de` até `ate` (AAAA-MM-DD); negativo quando `ate` já passou. */
const diasEntre = (de: string, ate: string) => Math.round((emUtc(ate) - emUtc(de)) / UM_DIA_MS);

/** Dia (AAAA-MM-DD) do instante no fuso de São Paulo: é nele que os prazos vencem, no fim do dia. */
export function diaDoPrazo(instante: Date): string {
  return instante.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/** Datas (AAAA-MM-DD) dos marcos da trilha. */
export type MarcosDaTrilha = { liberacao: string; envio: string; aprovacao: string };

/** @param dataInicio dia em que o evento começa (AAAA-MM-DD, São Paulo). */
export function marcosDaTrilha(tipo: TipoDaTrilha, dataInicio: string, prazos: PrazosDasTrilhas = PRAZOS_PADRAO): MarcosDaTrilha {
  const dias = prazos.marcos[tipo];
  return { liberacao: menosDias(dataInicio, dias.liberacao), envio: menosDias(dataInicio, dias.envio), aprovacao: menosDias(dataInicio, dias.aprovacao) };
}

/**
 * Trilha da pessoa no evento, pelo deslocamento da convocação principal. Sem deslocamento informado não é "sem voo":
 * fica sem classificação (nulo), para aparecer como pendência em vez de sumir da trilha com voo.
 */
export function trilhaDoDeslocamento(deslocamento: string | null): TipoDaTrilha | null {
  if (deslocamento === null) return null;
  return deslocamento === "VOO" ? "COM_VOO" : "SEM_VOO";
}

/**
 * A trilha sem voo sempre existe. A com voo existe quando alguém da escala vai de avião ou quando o evento ainda pode
 * precisar de voo: não foi marcado como "não precisa de voo" e não é do polo de casa (a equipe é de lá). Trilha que
 * não se aplica não gera pendência.
 */
export function trilhaAplicavel(tipo: TipoDaTrilha, evento: { semVoo: boolean; deCasa: boolean; pessoasDeAviao: number }): boolean {
  if (tipo === "SEM_VOO") return true;
  return evento.pessoasDeAviao > 0 || (!evento.semVoo && !evento.deCasa);
}

/**
 * Status da trilha quando a escala do evento é enviada, aprovada, não aprovada ou reaberta por inteiro. COMUNICADA é
 * do evento (as copys saíram): para a trilha, continua aprovada.
 */
export function statusDaTrilhaNoEvento(statusEscala: StatusEscala): StatusDaTrilha {
  switch (statusEscala) {
    case "SEM_ESCALA":
    case "RASCUNHO":
      return "EM_MONTAGEM";
    case "AGUARDANDO_APROVACAO":
      return "AGUARDANDO_APROVACAO";
    case "DEVOLVIDA":
      return "DEVOLVIDA";
    case "APROVADA":
    case "COMUNICADA":
      return "APROVADA";
    default: {
      const desconhecido: never = statusEscala;
      throw new Error(`status de escala desconhecido: ${String(desconhecido)}`);
    }
  }
}

export type EtapaDaTrilha = "ENVIO" | "APROVACAO";
export type ResponsavelDaEtapa = "OPERACIONAL" | "TATICO";

/** A etapa que falta: enviar (quem monta) ou aprovar (a líder). Aprovada, não falta nenhuma. */
export function etapaPendente(status: StatusDaTrilha): EtapaDaTrilha | null {
  switch (status) {
    case "EM_MONTAGEM":
    case "DEVOLVIDA":
      return "ENVIO";
    case "AGUARDANDO_APROVACAO":
      return "APROVACAO";
    case "APROVADA":
      return null;
    default: {
      const desconhecido: never = status;
      throw new Error(`status de trilha desconhecido: ${String(desconhecido)}`);
    }
  }
}

export function responsavelDaEtapa(etapa: EtapaDaTrilha): ResponsavelDaEtapa {
  return etapa === "ENVIO" ? "OPERACIONAL" : "TATICO";
}

const MARCO_DA_ETAPA: Record<EtapaDaTrilha, keyof MarcosDaTrilha> = { ENVIO: "envio", APROVACAO: "aprovacao" };

export function prazoDaEtapa(etapa: EtapaDaTrilha, marcos: MarcosDaTrilha): string {
  return marcos[MARCO_DA_ETAPA[etapa]];
}

/** Situação de uma etapa ainda pendente. O prazo vale até o fim do dia: no próprio dia ainda não está atrasada. */
export type SituacaoDePrazo = "NO_PRAZO" | "ATENCAO" | "ATRASADO";

/** `dias`: quantos faltam para o prazo; negativo = dias de atraso. */
export function situacaoDePrazo(prazo: string, hoje: string, diasDeAtencao: number = PRAZOS_PADRAO.diasDeAtencao): { situacao: SituacaoDePrazo; dias: number } {
  const dias = diasEntre(hoje, prazo);
  if (dias < 0) return { situacao: "ATRASADO", dias };
  return { situacao: dias <= diasDeAtencao ? "ATENCAO" : "NO_PRAZO", dias };
}

/** Etapa concluída: foi no prazo? Guardado no histórico, para o atraso continuar visível depois de resolvido. */
export function conclusaoDaEtapa(prazo: string, concluidaEm: string): { noPrazo: boolean; diasDeAtraso: number } {
  const diasDeAtraso = Math.max(0, diasEntre(prazo, concluidaEm));
  return { noPrazo: diasDeAtraso === 0, diasDeAtraso };
}

/**
 * Como a trilha aparece. AGUARDANDO_LIBERACAO, PENDENTE_DE_CRIACAO e EM_PREENCHIMENTO são leituras de EM_MONTAGEM:
 * antes da liberação, liberada sem ninguém e liberada com gente.
 */
export type EstadoDaTrilha =
  | "NAO_SE_APLICA"
  | "AGUARDANDO_LIBERACAO"
  | "PENDENTE_DE_CRIACAO"
  | "EM_PREENCHIMENTO"
  | "AGUARDANDO_APROVACAO"
  | "DEVOLVIDA"
  | "APROVADA";

export type PendenciaDaTrilha = { etapa: EtapaDaTrilha; responsavel: ResponsavelDaEtapa; prazo: string; dias: number; situacao: SituacaoDePrazo };

export type SituacaoDaTrilha = {
  tipo: TipoDaTrilha;
  aplicavel: boolean;
  status: StatusDaTrilha;
  estado: EstadoDaTrilha;
  pessoas: number;
  marcos: MarcosDaTrilha;
  /** A etapa que falta e o prazo dela. Nulo: aprovada, ainda não liberada, não se aplica ou evento encerrado. */
  pendencia: PendenciaDaTrilha | null;
};

export type EntradaDaSituacao = {
  tipo: TipoDaTrilha;
  status: StatusDaTrilha;
  aplicavel: boolean;
  /** Pessoas da escala nesta trilha. */
  pessoas: number;
  /** AAAA-MM-DD, São Paulo. */
  dataInicio: string;
  hoje: string;
  /** Evento cancelado ou já terminado: a trilha fica só para consulta. */
  encerrado?: boolean;
  prazos?: PrazosDasTrilhas;
};

function estadoDaTrilha(status: StatusDaTrilha, liberada: boolean, pessoas: number): EstadoDaTrilha {
  switch (status) {
    case "EM_MONTAGEM":
      if (!liberada) return "AGUARDANDO_LIBERACAO";
      return pessoas > 0 ? "EM_PREENCHIMENTO" : "PENDENTE_DE_CRIACAO";
    case "AGUARDANDO_APROVACAO":
    case "DEVOLVIDA":
    case "APROVADA":
      return status;
    default: {
      const desconhecido: never = status;
      throw new Error(`status de trilha desconhecido: ${String(desconhecido)}`);
    }
  }
}

/**
 * Estado e pendência da trilha no dia. Evento cadastrado depois de um marco não ganha prazo novo: a trilha já nasce
 * liberada e a etapa aparece atrasada pelos dias reais. O estado (fluxo) e a situação de prazo são coisas separadas:
 * uma trilha pode estar aguardando aprovação e atrasada ao mesmo tempo.
 */
export function situacaoDaTrilha({ tipo, status, aplicavel, pessoas, dataInicio, hoje, encerrado = false, prazos = PRAZOS_PADRAO }: EntradaDaSituacao): SituacaoDaTrilha {
  const marcos = marcosDaTrilha(tipo, dataInicio, prazos);
  const base = { tipo, aplicavel, status, pessoas, marcos };
  if (!aplicavel) return { ...base, estado: "NAO_SE_APLICA", pendencia: null };

  const estado = estadoDaTrilha(status, hoje >= marcos.liberacao, pessoas);
  const etapa = etapaPendente(status);
  if (encerrado || etapa === null || estado === "AGUARDANDO_LIBERACAO") return { ...base, estado, pendencia: null };

  const prazo = prazoDaEtapa(etapa, marcos);
  return { ...base, estado, pendencia: { etapa, responsavel: responsavelDaEtapa(etapa), prazo, ...situacaoDePrazo(prazo, hoje, prazos.diasDeAtencao) } };
}

// ---------------------------------------------------------------------------------------------------------------------
// Enviar, aprovar, não aprovar e reabrir por trilha (docs/07 §4.10). Cada trilha anda sozinha; o status da escala do
// evento (evento.status_escala) passa a ser um resumo das trilhas.

export type AcaoDaTrilha = "ENVIAR" | "APROVAR" | "DEVOLVER" | "REABRIR";

export type TransicaoDaTrilha = { para: StatusDaTrilha } | { erro: "TRANSICAO_INVALIDA" };

export function transicaoDaTrilha(atual: StatusDaTrilha, acao: AcaoDaTrilha): TransicaoDaTrilha {
  const invalida: TransicaoDaTrilha = { erro: "TRANSICAO_INVALIDA" };
  switch (acao) {
    case "ENVIAR":
      return atual === "EM_MONTAGEM" || atual === "DEVOLVIDA" ? { para: "AGUARDANDO_APROVACAO" } : invalida;
    case "APROVAR":
      return atual === "AGUARDANDO_APROVACAO" ? { para: "APROVADA" } : invalida;
    case "DEVOLVER":
      return atual === "AGUARDANDO_APROVACAO" ? { para: "DEVOLVIDA" } : invalida;
    case "REABRIR":
      return atual === "APROVADA" ? { para: "EM_MONTAGEM" } : invalida;
    default: {
      const desconhecida: never = acao;
      throw new Error(`ação de trilha desconhecida: ${String(desconhecida)}`);
    }
  }
}

/** Quem monta pode pôr e tirar gente da trilha: em montagem ou não aprovada. Com a líder ou aprovada, fica travada. */
export function trilhaEditavel(status: StatusDaTrilha): boolean {
  return status === "EM_MONTAGEM" || status === "DEVOLVIDA";
}

/**
 * Como o time chama cada frente: a de quem vai de avião é a "escala de avião"; a outra é só a "escala". "Trilha", na
 * tela, é o caminho de etapas do evento (`etapas.ts`); aqui no código o nome antigo continua.
 */
export function nomeDaTrilha(tipo: TipoDaTrilha): "escala de avião" | "escala" {
  return tipo === "COM_VOO" ? "escala de avião" : "escala";
}

/** Trilha de quem está na escala: sem deslocamento informado, a pessoa fica na sem voo até alguém dizer que vai de avião. */
export function trilhaDaPessoa(deslocamento: string | null): TipoDaTrilha {
  return trilhaDoDeslocamento(deslocamento) ?? "SEM_VOO";
}

export function motivoDaTravaDaTrilha(tipo: TipoDaTrilha, status: StatusDaTrilha): string {
  const nome = nomeDaTrilha(tipo);
  switch (status) {
    case "AGUARDANDO_APROVACAO":
      return `A ${nome} está com a líder para aprovação. Espere a decisão dela para mudar.`;
    case "APROVADA":
      return `A ${nome} já foi aprovada. Reabra a ${nome} para mudar.`;
    case "EM_MONTAGEM":
    case "DEVOLVIDA":
      return `A ${nome} não pode ser alterada agora.`;
    default: {
      const desconhecido: never = status;
      throw new Error(`status de trilha desconhecido: ${String(desconhecido)}`);
    }
  }
}

/**
 * A trilha entra na conta de a escala do evento estar aprovada? A sem voo, sempre. A com voo, quando alguém da escala vai
 * de avião ou quando ela já saiu da montagem. Evento em que ninguém voa não fica preso esperando uma trilha vazia: o
 * prazo dela continua aparecendo como pendência (`trilhaAplicavel`), mas não impede a aprovação da escala.
 */
export function trilhaContaNoEvento(tipo: TipoDaTrilha, status: StatusDaTrilha, pessoas: number): boolean {
  return tipo === "SEM_VOO" || pessoas > 0 || status !== "EM_MONTAGEM";
}

/**
 * Status da escala do evento a partir das trilhas que contam: não aprovada se alguma voltou; com a líder se alguma
 * espera; aprovada só com todas aprovadas (comunicada continua comunicada); senão, em montagem.
 */
export function statusDoEvento(trilhasQueContam: readonly StatusDaTrilha[], anterior: StatusEscala): StatusEscala {
  if (trilhasQueContam.includes("DEVOLVIDA")) return "DEVOLVIDA";
  if (trilhasQueContam.includes("AGUARDANDO_APROVACAO")) return "AGUARDANDO_APROVACAO";
  if (trilhasQueContam.length > 0 && trilhasQueContam.every((status) => status === "APROVADA")) return anterior === "COMUNICADA" ? "COMUNICADA" : "APROVADA";
  return anterior === "SEM_ESCALA" ? "SEM_ESCALA" : "RASCUNHO";
}
