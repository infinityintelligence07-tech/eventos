// Avisos dentro do sistema (docs/07 §4.13): o que cada aviso diz, para quem vai e a chave que impede a repetição.
// Decisões do Vitor (01/12/2026): os avisos ficam dentro do sistema (sino); os de quem monta vão para todo o time e os
// de aprovação para a líder; cada prazo tem três lembretes (dias de atenção antes, no dia e no dia seguinte) e para.
// Puro: recebe o que já foi lido e devolve os avisos prontos para gravar.

export const TIPOS_DE_AVISO = [
  "TRILHA_LIBERADA",
  "PRAZO_DE_ENVIO",
  "TRILHA_ENVIADA",
  "PRAZO_DE_APROVACAO",
  "TRILHA_NAO_APROVADA",
  "TRILHA_APROVADA",
  "PEDIDOS_LIBERADOS",
  "IMPEDIMENTO",
  "EVENTO_CONCLUIDO",
  "TRILHA_REABERTA",
  "PEDIDO_PARA_REVISAR",
  "DATA_DO_EVENTO_MUDOU",
  "EVENTO_CANCELADO",
  "PEDIDO_ALTERADO",
  "PEDIDO_CANCELADO",
] as const;
export type TipoDeAviso = (typeof TIPOS_DE_AVISO)[number];

/** Valores do CHECK aviso_audiencia_check. */
export type Audiencia = "TIME" | "LIDER" | "TIME_E_LIDER" | "AGENCIA";

export type NovoAviso = {
  tipo: TipoDeAviso;
  audiencia: Audiencia;
  eventoId: string | null;
  titulo: string;
  detalhe: string;
  /** Caminho dentro do sistema. */
  href: string;
  /** O mesmo aviso (mesma chave) só é gravado uma vez. */
  chave: string;
  /** Quem fez a ação não recebe o aviso dela. */
  autorUsuarioId?: string | null;
};

export type Aviso = { id: string; tipo: TipoDeAviso; titulo: string; detalhe: string; href: string; eventoId: string | null; criadoEm: Date; lido: boolean };

/** Quem lê: alguém do time (pelos perfis) ou alguém da agência. */
export type LeitorDeAvisos = { usuarioId: string; perfis: readonly string[] } | { acessoSdcId: string };

/** Os públicos de quem lê. A líder que também tem o perfil do time vê os dois. */
export function audienciasDoLeitor(leitor: LeitorDeAvisos): Audiencia[] {
  if ("acessoSdcId" in leitor) return ["AGENCIA"];
  const audiencias = new Set<Audiencia>();
  if (leitor.perfis.includes("EVENTOS_TIME")) audiencias.add("TIME").add("TIME_E_LIDER");
  if (leitor.perfis.includes("EVENTOS_LIDER")) audiencias.add("LIDER").add("TIME_E_LIDER");
  return [...audiencias];
}

export const DIAS_DE_GUARDA = 90;

// ---------------------------------------------------------------------------------------------------------------------
// Catálogo: o que a tela de Configurações mostra e liga ou desliga.

export type ItemDoCatalogo = { tipo: TipoDeAviso; nome: string; quando: string; quem: string };

const QUEM: Record<Audiencia, string> = { TIME: "Todo o time", LIDER: "A líder", TIME_E_LIDER: "Todo o time e a líder", AGENCIA: "A agência" };

export const AUDIENCIA_DO_TIPO: Record<TipoDeAviso, Audiencia> = {
  TRILHA_LIBERADA: "TIME",
  PRAZO_DE_ENVIO: "TIME",
  TRILHA_ENVIADA: "LIDER",
  PRAZO_DE_APROVACAO: "LIDER",
  TRILHA_NAO_APROVADA: "TIME",
  TRILHA_APROVADA: "TIME",
  PEDIDOS_LIBERADOS: "AGENCIA",
  IMPEDIMENTO: "TIME_E_LIDER",
  EVENTO_CONCLUIDO: "TIME_E_LIDER",
  TRILHA_REABERTA: "TIME",
  PEDIDO_PARA_REVISAR: "TIME",
  DATA_DO_EVENTO_MUDOU: "TIME",
  EVENTO_CANCELADO: "AGENCIA",
  PEDIDO_ALTERADO: "AGENCIA",
  PEDIDO_CANCELADO: "AGENCIA",
};

const TEXTOS: Record<TipoDeAviso, { nome: string; quando: string }> = {
  TRILHA_LIBERADA: { nome: "Escala liberada", quando: "No dia em que a escala (ou a escala de avião) libera." },
  PRAZO_DE_ENVIO: { nome: "Prazo de envio", quando: "Antes do prazo (dias de atenção), no dia e no dia seguinte, quando vence." },
  TRILHA_ENVIADA: { nome: "Escala enviada para aprovação", quando: "Na hora do envio." },
  PRAZO_DE_APROVACAO: { nome: "Prazo de aprovação", quando: "Antes do prazo (dias de atenção), no dia e no dia seguinte, quando vence." },
  TRILHA_NAO_APROVADA: { nome: "Escala não aprovada", quando: "Na hora, com o motivo e o prazo de envio, que não muda." },
  TRILHA_APROVADA: { nome: "Escala aprovada", quando: "Na hora, com quantos voos foram para a agência." },
  PEDIDOS_LIBERADOS: { nome: "Voos e hospedagens liberados para compra", quando: "Na hora da aprovação ou do pedido." },
  IMPEDIMENTO: { nome: "Impedimento na agência", quando: "Na hora em que a agência informa, com o motivo." },
  EVENTO_CONCLUIDO: { nome: "Evento concluído", quando: "Quando todas as etapas da trilha do evento ficam com o check." },
  TRILHA_REABERTA: { nome: "Escala reaberta", quando: "Na hora, com o motivo." },
  PEDIDO_PARA_REVISAR: { nome: "Pedido para revisar", quando: "Quando algo muda depois do pedido (saída da escala, data ou cancelamento)." },
  DATA_DO_EVENTO_MUDOU: { nome: "Data do evento alterada", quando: "Quando a data muda no IAM Control." },
  EVENTO_CANCELADO: { nome: "Evento cancelado", quando: "Quando o evento é cancelado e ainda há pedido com a agência." },
  PEDIDO_ALTERADO: { nome: "Pedido alterado pelo time", quando: "Na hora da alteração." },
  PEDIDO_CANCELADO: { nome: "Pedido cancelado pelo time", quando: "Na hora do cancelamento, com o motivo." },
};

export const CATALOGO_DE_AVISOS: ItemDoCatalogo[] = TIPOS_DE_AVISO.map((tipo) => ({ tipo, ...TEXTOS[tipo], quem: QUEM[AUDIENCIA_DO_TIPO[tipo]] }));

export const nomeDoAviso = (tipo: TipoDeAviso): string => TEXTOS[tipo].nome;

/** Chave em eventos.configuracao: "nao" desliga o tipo; qualquer outro valor (ou nada) deixa ligado. */
export const chaveDaConfiguracao = (tipo: TipoDeAviso): string => `aviso_${tipo.toLowerCase()}`;
export const VALOR_DESLIGADO = "nao";

/** Os tipos desligados, a partir do que está guardado em eventos.configuracao. */
export function tiposDesligados(valores: ReadonlyMap<string, string | null>): Set<TipoDeAviso> {
  return new Set(TIPOS_DE_AVISO.filter((tipo) => valores.get(chaveDaConfiguracao(tipo)) === VALOR_DESLIGADO));
}

// ---------------------------------------------------------------------------------------------------------------------
// Textos.

type Evento = { id: string; codigo: string | null; nome: string };
type Trilha = "COM_VOO" | "SEM_VOO";

const dataCurta = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const identificacao = (evento: Evento) => evento.codigo ?? evento.nome;
const trilha = (tipo: Trilha) => (tipo === "COM_VOO" ? "escala de avião" : "escala");
const plural = (quantidade: number, um: string, varios: string) => `${quantidade} ${quantidade === 1 ? um : varios}`;
const escala = (eventoId: string) => `/eventos/${eventoId}/escala`;
/** O motivo vai entre aspas; longo demais, é cortado (o inteiro continua no histórico e na tela). */
const citar = (texto: string) => `“${texto.length > 280 ? `${texto.slice(0, 277).trimEnd()}…` : texto}”`;
/** Um aviso por instante da ação: reenviar ou reaprovar avisa de novo. */
const quando = (instante: Date) => instante.toISOString();

export function avisoDeTrilhaEnviada(entrada: { evento: Evento; tipo: Trilha; por: string; aprovarAte: string; autorUsuarioId: string; instante: Date }): NovoAviso {
  return {
    tipo: "TRILHA_ENVIADA",
    audiencia: "LIDER",
    eventoId: entrada.evento.id,
    titulo: `Para aprovar · ${identificacao(entrada.evento)} · ${trilha(entrada.tipo)}`,
    detalhe: `Enviada por ${entrada.por}. Aprove até ${dataCurta(entrada.aprovarAte)}.`,
    href: "/escalas/aprovacao",
    chave: `enviada:${entrada.evento.id}:${entrada.tipo}:${quando(entrada.instante)}`,
    autorUsuarioId: entrada.autorUsuarioId,
  };
}

export function avisoDeTrilhaNaoAprovada(entrada: { evento: Evento; tipo: Trilha; motivo: string | null; enviarAte: string; autorUsuarioId: string; instante: Date }): NovoAviso {
  return {
    tipo: "TRILHA_NAO_APROVADA",
    audiencia: "TIME",
    eventoId: entrada.evento.id,
    titulo: `Não aprovada · ${identificacao(entrada.evento)} · ${trilha(entrada.tipo)}`,
    detalhe: `${entrada.motivo ? `${citar(entrada.motivo)} ` : ""}O prazo de envio continua ${dataCurta(entrada.enviarAte)}.`,
    href: escala(entrada.evento.id),
    chave: `nao-aprovada:${entrada.evento.id}:${entrada.tipo}:${quando(entrada.instante)}`,
    autorUsuarioId: entrada.autorUsuarioId,
  };
}

export function avisoDeTrilhaAprovada(entrada: { evento: Evento; tipo: Trilha; por: string; voosParaAAgencia: number; autorUsuarioId: string; instante: Date }): NovoAviso {
  const voos = entrada.tipo === "COM_VOO" && entrada.voosParaAAgencia > 0 ? ` ${plural(entrada.voosParaAAgencia, "voo foi", "voos foram")} para a agência.` : "";
  return {
    tipo: "TRILHA_APROVADA",
    audiencia: "TIME",
    eventoId: entrada.evento.id,
    titulo: `Aprovada · ${identificacao(entrada.evento)} · ${trilha(entrada.tipo)}`,
    detalhe: `Aprovada por ${entrada.por}.${voos}`,
    href: escala(entrada.evento.id),
    chave: `aprovada:${entrada.evento.id}:${entrada.tipo}:${quando(entrada.instante)}`,
    autorUsuarioId: entrada.autorUsuarioId,
  };
}

/** Para a agência: pedidos novos de um evento (os voos da trilha aprovada, um voo pedido à parte ou a hospedagem). */
export function avisoDePedidosLiberados(entrada: { evento: Evento & { dataInicio: string; dataFim: string }; oQue: "VOO" | "HOSPEDAGEM"; quantidade: number; motivo: "TRILHA_APROVADA" | "PEDIDO_DO_TIME"; instante: Date }): NovoAviso {
  const voo = entrada.oQue === "VOO";
  const liberados = voo ? plural(entrada.quantidade, "voo liberado", "voos liberados") : plural(entrada.quantidade, "hospedagem liberada", "hospedagens liberadas");
  const periodo = `Evento de ${dataCurta(entrada.evento.dataInicio)} a ${dataCurta(entrada.evento.dataFim)}.`;
  return {
    tipo: "PEDIDOS_LIBERADOS",
    audiencia: "AGENCIA",
    eventoId: entrada.evento.id,
    titulo: `${liberados} para ${voo ? "compra" : "reserva"} · ${identificacao(entrada.evento)}`,
    detalhe: `${entrada.motivo === "TRILHA_APROVADA" ? "A escala de avião foi aprovada." : "O time de eventos pediu."} ${periodo}`,
    href: voo ? "/sdc/voos" : "/sdc/hospedagem",
    chave: `liberados:${entrada.evento.id}:${entrada.oQue}:${quando(entrada.instante)}`,
  };
}

export function avisoDeImpedimento(entrada: { pedido: { id: string; referencia: string; tipo: "VOO" | "HOSPEDAGEM"; pessoaNome: string | null }; evento: Evento; motivo: string; autorUsuarioId: string | null; instante: Date }): NovoAviso {
  const { pedido, evento } = entrada;
  return {
    tipo: "IMPEDIMENTO",
    audiencia: "TIME_E_LIDER",
    eventoId: evento.id,
    titulo: `Impedimento na agência · ${pedido.referencia}`,
    detalhe: `${pedido.pessoaNome ?? "Hospedagem"} · ${identificacao(evento)} · ${citar(entrada.motivo)}`,
    href: pedido.tipo === "VOO" ? `/logistica/voos?evento=${evento.id}&ref=${pedido.referencia}` : `/logistica/hospedagem?evento=${evento.id}`,
    chave: `impedimento:${pedido.id}:${quando(entrada.instante)}`,
    autorUsuarioId: entrada.autorUsuarioId,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Exceções depois da aprovação (docs/07 §4.14).

export function avisoDeTrilhaReaberta(entrada: { evento: Evento; tipo: Trilha; motivo: string; por: string; enviarAte: string; autorUsuarioId: string; instante: Date }): NovoAviso {
  return {
    tipo: "TRILHA_REABERTA",
    audiencia: "TIME",
    eventoId: entrada.evento.id,
    titulo: `Reaberta · ${identificacao(entrada.evento)} · ${trilha(entrada.tipo)}`,
    detalhe: `${citar(entrada.motivo)} Reaberta por ${entrada.por}. O prazo de envio continua ${dataCurta(entrada.enviarAte)}.`,
    href: escala(entrada.evento.id),
    chave: `reaberta:${entrada.evento.id}:${entrada.tipo}:${quando(entrada.instante)}`,
    autorUsuarioId: entrada.autorUsuarioId,
  };
}

/** Para o time: pedidos que ganharam a marca "Revisar". `porque`: "Saiu da escala", "A data do evento mudou"... */
export function avisoDePedidosParaRevisar(entrada: { evento: Evento; referencias: readonly string[]; porque: string; detalhe: string | null; pessoaNome?: string | null; autorUsuarioId: string | null; chave: string }): NovoAviso | null {
  if (entrada.referencias.length === 0) return null;
  const quais = entrada.referencias.length === 1 ? entrada.referencias[0]! : `${entrada.referencias.length} pedidos`;
  const quem = entrada.pessoaNome ? `${entrada.pessoaNome} · ` : "";
  return {
    tipo: "PEDIDO_PARA_REVISAR",
    audiencia: "TIME",
    eventoId: entrada.evento.id,
    titulo: `Revisar ${quais} · ${identificacao(entrada.evento)}`,
    detalhe: `${quem}${entrada.porque}.${entrada.detalhe ? ` ${entrada.detalhe}` : ""} Nada foi cancelado: decida entre alterar, cancelar ou manter.`,
    href: "/logistica/voos",
    chave: entrada.chave,
    autorUsuarioId: entrada.autorUsuarioId,
  };
}

export function avisoDeDataAlterada(entrada: { evento: Evento; oQueMudou: string; pedidos: number; instante: Date }): NovoAviso {
  return {
    tipo: "DATA_DO_EVENTO_MUDOU",
    audiencia: "TIME",
    eventoId: entrada.evento.id,
    titulo: `A data mudou · ${identificacao(entrada.evento)}`,
    detalhe: `${entrada.oQueMudou} Os prazos das etapas que faltam foram recalculados${entrada.pedidos > 0 ? ` e ${plural(entrada.pedidos, "pedido ficou", "pedidos ficaram")} para revisar` : ""}.`,
    href: `/eventos/${entrada.evento.id}`,
    // O instante entra na chave: a data pode ir e voltar, e cada mudança é um aviso.
    chave: `data:${entrada.evento.id}:${quando(entrada.instante)}`,
  };
}

/** Para a agência: o evento foi cancelado e ela ainda tem pedido dele. */
export function avisoDeEventoCancelado(entrada: { evento: Evento; pedidos: number; instante: Date }): NovoAviso | null {
  if (entrada.pedidos === 0) return null;
  return {
    tipo: "EVENTO_CANCELADO",
    audiencia: "AGENCIA",
    eventoId: entrada.evento.id,
    titulo: `Evento cancelado · ${identificacao(entrada.evento)}`,
    detalhe: `Não compre: ${plural(entrada.pedidos, "pedido está", "pedidos estão")} em revisão pelo time de eventos.`,
    href: "/sdc/voos",
    chave: `cancelado:${entrada.evento.id}:${quando(entrada.instante)}`,
  };
}

type PedidoNoAviso = { id: string; referencia: string; tipo: "VOO" | "HOSPEDAGEM"; pessoaNome: string | null };

export function avisoDePedidoAlterado(entrada: { pedido: PedidoNoAviso; evento: Evento; jaComprado: boolean; instante: Date }): NovoAviso {
  return {
    tipo: "PEDIDO_ALTERADO",
    audiencia: "AGENCIA",
    eventoId: entrada.evento.id,
    titulo: `Pedido alterado pelo time · ${entrada.pedido.referencia}`,
    detalhe: `${entrada.pedido.pessoaNome ?? "Hospedagem"} · ${identificacao(entrada.evento)}. ${entrada.jaComprado ? "Confira o pedido e registre a compra de novo." : "Confira o pedido antes de comprar."}`,
    href: entrada.pedido.tipo === "VOO" ? "/sdc/voos" : "/sdc/hospedagem",
    chave: `alterado:${entrada.pedido.id}:${quando(entrada.instante)}`,
  };
}

export function avisoDePedidoCancelado(entrada: { pedido: PedidoNoAviso; evento: Evento; motivo: string | null; jaComprado: boolean; instante: Date }): NovoAviso {
  return {
    tipo: "PEDIDO_CANCELADO",
    audiencia: "AGENCIA",
    eventoId: entrada.evento.id,
    titulo: `Pedido cancelado pelo time · ${entrada.pedido.referencia}`,
    detalhe: `${entrada.pedido.pessoaNome ?? "Hospedagem"} · ${identificacao(entrada.evento)}.${entrada.motivo ? ` ${citar(entrada.motivo)}` : ""}${entrada.jaComprado ? " A compra já estava registrada: combine com o time o que fazer com ela." : ""}`,
    href: entrada.pedido.tipo === "VOO" ? "/sdc/voos" : "/sdc/hospedagem",
    chave: `cancelado-pedido:${entrada.pedido.id}`,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Avisos do dia (o job das 6h): liberação, os três lembretes de cada prazo e o evento concluído.

/** O que o aviso precisa de cada trilha do quadro (docs/07 §4.12); a trilha do quadro serve como está. */
export type TrilhaParaAviso = {
  evento: Evento & { vagas: number; preenchidas: number };
  tipo: Trilha;
  estado: string;
  pessoas: number;
  voosFaltando: number;
  marcos: { liberacao: string; envio: string; aprovacao: string };
  pendencia: { etapa: "ENVIO" | "APROVACAO"; prazo: string; dias: number } | null;
};

type Marco = "ATENCAO" | "HOJE" | "VENCIDO";

/** O lembrete do dia para um prazo, se houver: faltando os dias de atenção, no dia e no dia seguinte. Fora disso, nada. */
function marcoDoDia(dias: number, diasDeAtencao: number): Marco | null {
  if (dias === -1) return "VENCIDO";
  if (dias === 0) return "HOJE";
  return dias > 0 && dias === diasDeAtencao ? "ATENCAO" : null;
}

const UM_DIA_MS = 24 * 60 * 60 * 1000;
const ontem = (dia: string) => new Date(Date.parse(`${dia}T00:00:00Z`) - UM_DIA_MS).toISOString().slice(0, 10);
const emDias = (dias: number) => (dias === 1 ? "amanhã" : `em ${dias} dias`);

function oQueFalta(item: TrilhaParaAviso): string {
  if (item.tipo === "SEM_VOO") return item.evento.vagas > 0 ? `${item.evento.preenchidas} de ${item.evento.vagas} vagas.` : "Vagas ainda não definidas.";
  if (item.pessoas === 0) return "Ninguém de avião ainda.";
  return item.voosFaltando > 0 ? `Falta o voo de ${plural(item.voosFaltando, "pessoa", "pessoas")}.` : `${plural(item.pessoas, "pessoa", "pessoas")} de avião, com o voo preenchido.`;
}

function avisoDePrazo(item: TrilhaParaAviso, marco: Marco): NovoAviso {
  const pendencia = item.pendencia!;
  const envio = pendencia.etapa === "ENVIO";
  const sobre = `${identificacao(item.evento)} · ${trilha(item.tipo)}`;
  const prazo = dataCurta(pendencia.prazo);
  const titulo = {
    ATENCAO: envio ? `Vence ${emDias(pendencia.dias)} · ${sobre}` : `Aprovação vence ${emDias(pendencia.dias)} · ${sobre}`,
    HOJE: envio ? `Vence hoje · ${sobre}` : `Aprovação vence hoje · ${sobre}`,
    VENCIDO: envio ? `Envio atrasado · ${sobre}` : `Aprovação atrasada · ${sobre}`,
  }[marco];
  const detalhe = {
    ATENCAO: envio ? `Prazo de envio: ${prazo}. ${oQueFalta(item)}` : `Prazo de aprovação: ${prazo}.`,
    HOJE: envio ? `Envie para aprovação até o fim do dia. ${oQueFalta(item)}` : "Aprove ou não aprove até o fim do dia.",
    VENCIDO: envio ? `O prazo era ontem, ${prazo}. ${oQueFalta(item)}` : `O prazo era ontem, ${prazo}.`,
  }[marco];
  return {
    tipo: envio ? "PRAZO_DE_ENVIO" : "PRAZO_DE_APROVACAO",
    audiencia: envio ? "TIME" : "LIDER",
    eventoId: item.evento.id,
    titulo,
    detalhe,
    href: envio ? escala(item.evento.id) : "/escalas/aprovacao",
    // O prazo entra na chave: se a data do evento mudar, o prazo novo tem os lembretes dele.
    chave: `prazo:${item.evento.id}:${item.tipo}:${pendencia.etapa}:${pendencia.prazo}:${marco}`,
  };
}

/**
 * Os avisos do dia para as trilhas do quadro. A liberação avisa no dia (e no seguinte, se o job não rodou): trilha que
 * já estava liberada antes não gera aviso atrasado.
 */
export function avisosDoDia(trilhas: readonly TrilhaParaAviso[], { hoje, diasDeAtencao }: { hoje: string; diasDeAtencao: number }): NovoAviso[] {
  return trilhas.flatMap((item): NovoAviso[] => {
    const avisos: NovoAviso[] = [];
    const liberouAgora = item.marcos.liberacao === hoje || item.marcos.liberacao === ontem(hoje);
    if (liberouAgora && (item.estado === "PENDENTE_DE_CRIACAO" || item.estado === "EM_PREENCHIMENTO")) {
      avisos.push({
        tipo: "TRILHA_LIBERADA",
        audiencia: "TIME",
        eventoId: item.evento.id,
        titulo: `Liberada · ${identificacao(item.evento)} · ${trilha(item.tipo)}`,
        detalhe: `Liberou em ${dataCurta(item.marcos.liberacao)}. Envie até ${dataCurta(item.marcos.envio)}.`,
        href: escala(item.evento.id),
        chave: `liberada:${item.evento.id}:${item.tipo}:${item.marcos.liberacao}`,
      });
    }
    const marco = item.pendencia ? marcoDoDia(item.pendencia.dias, diasDeAtencao) : null;
    if (marco) avisos.push(avisoDePrazo(item, marco));
    return avisos;
  });
}

export function avisoDeEventoConcluido(evento: Evento): NovoAviso {
  return {
    tipo: "EVENTO_CONCLUIDO",
    audiencia: "TIME_E_LIDER",
    eventoId: evento.id,
    titulo: `Evento concluído · ${identificacao(evento)}`,
    detalhe: "Todas as etapas da trilha do evento estão com o check.",
    href: `/eventos/${evento.id}`,
    chave: `concluido:${evento.id}`,
  };
}
