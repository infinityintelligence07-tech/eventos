import { type AtorDaEscrita, ConflitoDeVersaoError, type Executor, type LinhaDaFila, RegraDeNegocioError, transacao } from "@/fluxos/_base";
import { ErroDaEscala, EscalaMudouError, mensagemDaListaRecusada, RegraVagasInvalidaError } from "@/modules/escala";

/** Mesmo formato em todos os fluxos (docs/07 §7.3). */
export type ItemDoInicio = {
  chave: string;
  titulo: string;
  quantidade: number;
  href: string;
  exemplos: { rotulo: string; detalhe?: string; href: string }[];
  /** Só alimenta um número do topo; não vira cartão. */
  semCartao?: boolean;
  /** Os exemplos já são a lista inteira (as situações, com os totais): o cartão não mostra "e mais N". */
  listaCompleta?: boolean;
  /** Linhas da fila "Precisa de ação" do Painel de controle. */
  fila?: LinhaDaFila[];
  /** Dia (AAAA-MM-DD) de cada pendência, quando ela não vira linha da fila (Masterclasses por semana). */
  datas?: string[];
  /** O que vem pela frente e ainda não é pendência (trilhas que liberam em breve). */
  agenda?: { dia: string; rotulo: string; detalhe: string; href: string }[];
};

export const EXEMPLOS_NO_INICIO = 6;

/** Erro de regra vira mensagem da tela; compare-and-set perdido vira "recarregue". */
export function traduzirErro(erro: unknown): never {
  if (erro instanceof ErroDaEscala) throw new RegraDeNegocioError(erro.mensagem);
  if (erro instanceof EscalaMudouError) throw new ConflitoDeVersaoError(erro.message);
  if (erro instanceof RegraVagasInvalidaError) throw new RegraDeNegocioError(`A regra de vagas não é válida: ${erro.erros.join("; ")}.`);
  const listaRecusada = mensagemDaListaRecusada(erro);
  if (listaRecusada) throw new RegraDeNegocioError(listaRecusada);
  throw erro;
}

export async function escrever<T>(ator: AtorDaEscrita, trabalho: (tx: Executor) => Promise<T>): Promise<T> {
  try {
    return await transacao(ator, trabalho);
  } catch (erro: unknown) {
    traduzirErro(erro);
  }
}

const FORMATO_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function ehUuid(texto: string | undefined | null): texto is string {
  return typeof texto === "string" && FORMATO_UUID.test(texto);
}
