import { type Ator, pode } from "@/core/autorizacao";

export type ItemDoMenu =
  | "Painel de controle"
  | "Dashboard"
  | "Calendário"
  | "Escalas"
  | "Central de conversas"
  | "Comunicação"
  | "Disponibilidade"
  | "Pessoas"
  | "Voos"
  | "Hospedagem"
  | "Custos"
  | "Configurações"
  | "Visão da agência";

/** Pendências de cada item (as mesmas da fila do Painel de controle), para o contador ao lado do nome. */
export type ContadoresDoMenu = Partial<Record<ItemDoMenu, number>>;

/** Blocos do menu lateral. `null` = sem título (o Painel de controle e a Dashboard, no topo). */
export type GrupoDoMenu = "Operação" | "Comunicação e logística" | "Gestão";
export const GRUPOS_DO_MENU: (GrupoDoMenu | null)[] = [null, "Operação", "Comunicação e logística", "Gestão"];

/**
 * `raizes` acendem o item também nas subrotas (ex.: /escalas/aprovacao acende Escalas). Voos e Hospedagem dividem
 * /logistica: Voos fica só com as passagens; Hospedagem tem os quartos e os créditos de hotel. As caronas ficam na
 * escala do evento (/logistica/caronas é só um redirecionamento para lá). A ordem aqui é a do menu, dentro de cada grupo.
 */
export type RotaDoMenu = {
  nome: ItemDoMenu;
  href: string;
  raizes: string[];
  grupo: GrupoDoMenu | null;
  /** Tela que ainda vai chegar: o item já aparece, com a etiqueta "em breve", e abre uma prévia. */
  emBreve?: true;
  /** Só aparece para quem está na lista de core/autorizacao/visao-da-agencia.ts. */
  soParaQuemVeAAgencia?: true;
};

export const ROTAS_DO_MENU: RotaDoMenu[] = [
  // A antiga "Início" (a rota continua /inicio): o que precisa de ação hoje.
  { nome: "Painel de controle", href: "/inicio", raizes: ["/inicio"], grupo: null },
  // Indicadores: a visão Geral (/dashboard) e a do Staff (/dashboard/staff) são abas dentro da página.
  { nome: "Dashboard", href: "/dashboard", raizes: ["/dashboard"], grupo: null },
  { nome: "Calendário", href: "/calendario", raizes: ["/calendario"], grupo: "Operação" },
  { nome: "Disponibilidade", href: "/disponibilidade", raizes: ["/disponibilidade"], grupo: "Operação" },
  { nome: "Escalas", href: "/escalas", raizes: ["/escalas"], grupo: "Operação" },
  // Conversar com o staff pelo sistema (números corporativos ligados pelo WAHA). Por enquanto só a prévia.
  { nome: "Central de conversas", href: "/central-de-conversas", raizes: ["/central-de-conversas"], grupo: "Comunicação e logística", emBreve: true },
  { nome: "Comunicação", href: "/comunicacao", raizes: ["/comunicacao"], grupo: "Comunicação e logística" },
  { nome: "Voos", href: "/logistica/voos", raizes: ["/logistica/voos"], grupo: "Comunicação e logística" },
  { nome: "Hospedagem", href: "/logistica/hospedagem", raizes: ["/logistica/hospedagem", "/logistica/caronas", "/logistica/creditos"], grupo: "Comunicação e logística" },
  { nome: "Pessoas", href: "/pessoas", raizes: ["/pessoas"], grupo: "Gestão" },
  { nome: "Custos", href: "/custos", raizes: ["/custos"], grupo: "Gestão" },
  { nome: "Configurações", href: "/configuracoes/regras-de-custo", raizes: ["/configuracoes"], grupo: "Gestão" },
  // A tela da agência (voos e hospedagem) como ela vê, só leitura, para conferir se os pedidos estão chegando.
  { nome: "Visão da agência", href: "/visao-da-agencia/voos", raizes: ["/visao-da-agencia"], grupo: "Gestão", soParaQuemVeAAgencia: true },
];

/**
 * Primeira tela de Configurações para o ator: a líder abre em Regras de custo; o time, que só consulta as regras
 * (docs/09 §4.2), abre em Modelos de copy, que ele edita.
 */
export function inicioDasConfiguracoes(ator: Pick<Ator, "perfis">): string {
  return pode(ator, "config.regras_custo") ? "/configuracoes/regras-de-custo" : "/configuracoes/modelos-de-copy";
}

/**
 * Todo o menu é de leitura para os dois perfis; muda só o destino de Configurações. A "Visão da agência" só entra
 * para quem está na lista (`veAAgencia`, calculado no servidor pelo layout).
 */
export function rotasDoMenu(ator: Pick<Ator, "perfis"> & { veAAgencia?: boolean }): RotaDoMenu[] {
  return ROTAS_DO_MENU.filter((rota) => !rota.soParaQuemVeAAgencia || ator.veAAgencia === true).map((rota) =>
    rota.nome === "Configurações" ? { ...rota, href: inicioDasConfiguracoes(ator) } : rota,
  );
}

const ABA_DO_EVENTO: Record<string, ItemDoMenu> = {
  escala: "Escalas",
  comunicacao: "Comunicação",
  // A aba Logística do evento junta voos, hospedagem e caronas: abre em Voos, então acende Voos.
  logistica: "Voos",
  custos: "Custos",
};

/**
 * Item aceso no menu. Nas telas do evento vale a origem (doc 08 §2): /eventos/[id]/escala acende Escalas,
 * /eventos/[id]/comunicacao acende Comunicação…; o Resumo (/eventos/[id]) acende Calendário.
 */
export function itemAtivoDoMenu(caminho: string): ItemDoMenu | null {
  const doEvento = /^\/eventos\/[^/]+(?:\/([^/]+))?/.exec(caminho);
  if (doEvento) return (doEvento[1] && ABA_DO_EVENTO[doEvento[1]]) || "Calendário";
  return ROTAS_DO_MENU.find((rota) => rota.raizes.some((raiz) => caminho === raiz || caminho.startsWith(`${raiz}/`)))?.nome ?? null;
}
