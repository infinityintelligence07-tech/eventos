// O que o app está fazendo agora por causa de um clique (docs/08 §3.12). Sem React: o indicador (atividade.tsx)
// assina, e quem dispara trabalho (useAcao, BotaoDeEnvio, links, useRoteador) avisa aqui.

/** "salvando" = uma ação gravando; "carregando" = uma tela a caminho. */
export type Atividade = "salvando" | "carregando";

/** Navegação que não muda o endereço (cancelada, redirecionada de volta) não deixa o indicador preso. */
export const LIMITE_DA_NAVEGACAO_MS = 15_000;

export type RegistroDeAtividade = {
  /** Começa um trabalho e devolve quem o encerra (chamar duas vezes não desconta duas). */
  iniciar(tipo: Atividade): () => void;
  /** Uma navegação por vez: a nova substitui a anterior. */
  navegacaoIniciada(): void;
  navegacaoConcluida(): void;
  /** Gravar vence carregar: é o que a pessoa mais precisa saber que ainda não terminou. */
  atual(): Atividade | null;
  assinar(ouvinte: () => void): () => void;
};

export function criarRegistroDeAtividade(
  relogio: { depois: (ms: number, fazer: () => void) => unknown; cancelar: (marcado: unknown) => void } = {
    depois: (ms, fazer) => setTimeout(fazer, ms),
    cancelar: (marcado) => clearTimeout(marcado as ReturnType<typeof setTimeout>),
  },
): RegistroDeAtividade {
  const emCurso: Record<Atividade, number> = { salvando: 0, carregando: 0 };
  const ouvintes = new Set<() => void>();
  let navegacao: { encerrar: () => void; limite: unknown } | null = null;
  let anterior: Atividade | null = null;

  const atual = (): Atividade | null => (emCurso.salvando > 0 ? "salvando" : emCurso.carregando > 0 ? "carregando" : null);
  function avisar() {
    const agora = atual();
    if (agora === anterior) return;
    anterior = agora;
    for (const ouvinte of ouvintes) ouvinte();
  }

  function iniciar(tipo: Atividade) {
    emCurso[tipo] += 1;
    avisar();
    let encerrado = false;
    return () => {
      if (encerrado) return;
      encerrado = true;
      emCurso[tipo] -= 1;
      avisar();
    };
  }

  function navegacaoConcluida() {
    if (!navegacao) return;
    relogio.cancelar(navegacao.limite);
    navegacao.encerrar();
    navegacao = null;
  }

  return {
    iniciar,
    navegacaoIniciada() {
      navegacaoConcluida();
      navegacao = { encerrar: iniciar("carregando"), limite: relogio.depois(LIMITE_DA_NAVEGACAO_MS, navegacaoConcluida) };
    },
    navegacaoConcluida,
    atual,
    assinar(ouvinte) {
      ouvintes.add(ouvinte);
      return () => ouvintes.delete(ouvinte);
    },
  };
}

/** Um só por aba: o indicador fica no layout e os formulários, em qualquer lugar da árvore. */
export const atividade = criarRegistroDeAtividade();

export type CliqueEmLink = {
  /** O `href` já resolvido (a.href) e o endereço em que a pessoa está. */
  destino: string;
  aqui: string;
  target?: string | null;
  download?: boolean;
  /** Botão do mouse (0 = principal) e teclas que abrem em outra aba ou baixam. */
  botao?: number;
  comTecla?: boolean;
};

/** O clique leva a outra tela deste app, nesta aba? Só aí o indicador de "carregando" aparece. */
export function levaAOutraTela({ destino, aqui, target, download = false, botao = 0, comTecla = false }: CliqueEmLink): boolean {
  if (botao !== 0 || comTecla || download) return false;
  if (target && target !== "_self") return false;
  let para: URL;
  let de: URL;
  try {
    para = new URL(destino);
    de = new URL(aqui);
  } catch {
    return false;
  }
  if (para.origin !== de.origin) return false;
  // Rotas que respondem arquivo ou saem do app (comprovante, exportação, encerrar sessão) não trocam de tela aqui.
  if (para.pathname.startsWith("/api/") || para.pathname.startsWith("/auth/")) return false;
  // Mesmo endereço (ou só a âncora mudou): nada é pedido ao servidor.
  return para.pathname !== de.pathname || para.search !== de.search;
}
