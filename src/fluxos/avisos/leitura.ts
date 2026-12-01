import { type AtorDaEscrita, type AtorSdcDaEscrita, bancoParaEscrita, bancoParaLeitura, EscritaDesligadaError, RegraDeNegocioError, transacao } from "@/fluxos/_base";
import { type Aviso, CATALOGO_DE_AVISOS, chaveDaConfiguracao, criarRepositorioAvisos, type ItemDoCatalogo, type LeitorDeAvisos, nomeDoAviso, type TipoDeAviso, TIPOS_DE_AVISO, VALOR_DESLIGADO } from "@/modules/avisos";
import { criarRepositorioComunicacao } from "@/modules/comunicacao";

// O sino e a página de avisos (docs/08 §4.7), para o time e para a agência, e a tela Configurações › Avisos.

export const AVISOS_NO_SINO = 8;
export const AVISOS_NA_PAGINA = 100;

/** Grupos do filtro "tipo" da página: junta os tipos que tratam do mesmo assunto. */
export const GRUPOS_DE_AVISO = [
  { valor: "prazos", rotulo: "Prazos e liberação", tipos: ["TRILHA_LIBERADA", "PRAZO_DE_ENVIO", "PRAZO_DE_APROVACAO"] },
  { valor: "aprovacao", rotulo: "Envio e aprovação", tipos: ["TRILHA_ENVIADA", "TRILHA_APROVADA", "TRILHA_NAO_APROVADA", "TRILHA_REABERTA"] },
  { valor: "agencia", rotulo: "Agência e pedidos", tipos: ["PEDIDOS_LIBERADOS", "IMPEDIMENTO", "PEDIDO_PARA_REVISAR", "PEDIDO_ALTERADO", "PEDIDO_CANCELADO"] },
  { valor: "evento", rotulo: "Evento", tipos: ["EVENTO_CONCLUIDO", "DATA_DO_EVENTO_MUDOU", "EVENTO_CANCELADO"] },
] as const satisfies readonly { valor: string; rotulo: string; tipos: readonly TipoDeAviso[] }[];

export type GrupoDeAviso = (typeof GRUPOS_DE_AVISO)[number]["valor"];

export type SinoDeAvisos = { naoLidos: number; total: number; avisos: Aviso[] };

/** O que o sino mostra: quantos não lidos e os últimos avisos. */
export async function carregarSinoDeAvisos(leitor: LeitorDeAvisos): Promise<SinoDeAvisos> {
  const repositorio = criarRepositorioAvisos(await bancoParaLeitura());
  const [contagem, avisos] = await Promise.all([repositorio.contar(leitor), repositorio.doLeitor(leitor, { limite: AVISOS_NO_SINO })]);
  return { ...contagem, avisos };
}

export type PaginaDeAvisos = SinoDeAvisos & { filtros: { soNaoLidos: boolean; grupo: GrupoDeAviso | null } };

export async function carregarAvisos(leitor: LeitorDeAvisos, pedido: { ver?: string | null; tipo?: string | null }): Promise<PaginaDeAvisos> {
  const repositorio = criarRepositorioAvisos(await bancoParaLeitura());
  const soNaoLidos = pedido.ver === "nao-lidos";
  const grupo = GRUPOS_DE_AVISO.find((opcao) => opcao.valor === pedido.tipo) ?? null;
  const [contagem, avisos] = await Promise.all([repositorio.contar(leitor), repositorio.doLeitor(leitor, { soNaoLidos, tipos: grupo?.tipos, limite: AVISOS_NA_PAGINA })]);
  return { ...contagem, avisos, filtros: { soNaoLidos, grupo: grupo?.valor ?? null } };
}

/**
 * Marca um aviso (ou todos, sem `avisoId`) como lido. Passa pelas travas de escrita, mas não entra no histórico: ler
 * um aviso não é ação de negócio (docs/09 §7.2 tem esta exceção).
 */
export async function marcarAvisosComoLidos(leitor: LeitorDeAvisos, quem: AtorDaEscrita | AtorSdcDaEscrita, { avisoId, agora }: { avisoId?: string; agora: Date }): Promise<number> {
  return criarRepositorioAvisos(await bancoParaEscrita(quem)).marcarComoLido(leitor, { avisoId, instante: agora });
}

/**
 * Abrir um aviso: marca como lido e devolve para onde ele leva. Nulo = o aviso não existe ou não é deste leitor. Com a
 * escrita desligada (ambiente só de leitura) o aviso abre do mesmo jeito, só não fica marcado.
 */
export async function abrirAviso(leitor: LeitorDeAvisos, quem: AtorDaEscrita | AtorSdcDaEscrita, { avisoId, agora }: { avisoId: string; agora: Date }): Promise<string | null> {
  const [aviso] = await criarRepositorioAvisos(await bancoParaLeitura()).doLeitor(leitor, { avisoId, limite: 1 });
  if (!aviso) return null;
  if (!aviso.lido) {
    try {
      await marcarAvisosComoLidos(leitor, quem, { avisoId, agora });
    } catch (erro: unknown) {
      if (!(erro instanceof EscritaDesligadaError)) throw erro;
    }
  }
  return aviso.href;
}

// ---------------------------------------------------------------------------------------------------------------------
// Configurações › Avisos: a líder liga e desliga cada tipo.

export type ConfiguracaoDeAvisos = { itens: (ItemDoCatalogo & { ligado: boolean })[] };

export async function carregarConfiguracaoDeAvisos(): Promise<ConfiguracaoDeAvisos> {
  const desligados = await criarRepositorioAvisos(await bancoParaLeitura()).desligados();
  return { itens: CATALOGO_DE_AVISOS.map((item) => ({ ...item, ligado: !desligados.has(item.tipo) })) };
}

export async function definirAviso({ tipo, ligado }: { tipo: string; ligado: boolean }, ator: AtorDaEscrita, agora: Date): Promise<{ nome: string; ligado: boolean }> {
  const conhecido = TIPOS_DE_AVISO.find((opcao) => opcao === tipo);
  if (!conhecido) throw new RegraDeNegocioError("Tipo de aviso desconhecido.");
  return transacao(ator, async (tx) => {
    await criarRepositorioComunicacao(tx).salvarConfiguracao(chaveDaConfiguracao(conhecido), ligado ? null : VALOR_DESLIGADO, { usuarioId: ator.usuarioId, instante: agora });
    return { nome: nomeDoAviso(conhecido), ligado };
  });
}
