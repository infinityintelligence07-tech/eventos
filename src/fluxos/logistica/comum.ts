import { ConflitoDeVersaoError, type LinhaDaFila, RegraDeNegocioError } from "@/fluxos/_base";
import { ErroDaLogistica, LogisticaMudouError } from "@/modules/logistica";

/** Item do Início (docs/07 §7.3). */
export type ItemDoInicio = {
  chave: string;
  titulo: string;
  /** Quando o texto depende de configuração (dias do aviso de voos); sem ela, o Início usa a microcopy fixa. */
  explicacao?: string;
  quantidade: number;
  href: string;
  exemplos: { rotulo: string; detalhe?: string; href: string }[];
  /** Só alimenta um número do topo do Painel de controle; não entra na fila nem no "Em dia". */
  semCartao?: boolean;
  /** Linhas da fila "Precisa de ação" do Painel de controle. */
  fila?: LinhaDaFila[];
};

export const LIMITE_DE_EXEMPLOS = 6;

/** Erros do módulo viram mensagem da tela (RegraDeNegocioError) ou "recarregue" (ConflitoDeVersaoError). */
export async function traduzirErros<T>(trabalho: () => Promise<T>): Promise<T> {
  try {
    return await trabalho();
  } catch (erro: unknown) {
    if (erro instanceof ErroDaLogistica) throw new RegraDeNegocioError(erro.mensagem);
    if (erro instanceof LogisticaMudouError) throw new ConflitoDeVersaoError(erro.message);
    throw erro;
  }
}
