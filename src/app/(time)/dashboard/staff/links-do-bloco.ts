import { enderecoCom, type Parametros } from "../_componentes/parametros";

const CAMINHO = "/dashboard/staff";

/** O texto visível "Ver menos" não diz de qual bloco é. O rótulo completo fica para o leitor de tela. */
export const ROTULO_VER_MENOS_SEM_SERVIR = "Ver menos no bloco de eventos seguidos sem servir";

export type LinkDoBloco = { href: string; scroll: false; "aria-label"?: string };

/** Os três links do bloco. A âncora `#sem-servir` fica; a página não rola. */
export function linksDoBlocoSemServir(parametros: Parametros): { verTodas: LinkDoBloco; verMenos: LinkDoBloco & { "aria-label": string }; limparPoloEFuncao: LinkDoBloco } {
  return {
    verTodas: { href: enderecoCom(CAMINHO, parametros, { semServir: "todos" }, "sem-servir"), scroll: false },
    verMenos: {
      href: enderecoCom(CAMINHO, parametros, { semServir: null }, "sem-servir"),
      scroll: false,
      "aria-label": ROTULO_VER_MENOS_SEM_SERVIR,
    },
    limparPoloEFuncao: { href: enderecoCom(CAMINHO, parametros, { polo: null, funcao: null }, "sem-servir"), scroll: false },
  };
}
