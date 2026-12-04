import { type CampoDoErroDoIntervalo, lerIntervalo } from "@/modules/indicadores";

import { type NomesDoPeriodo, parametrosOcultosDoSeletor } from "./seletor-de-periodo-parametros";

// A navegação do seletor. O componente chama isto e empurra o `href` com `scroll: false`:
// não há GET de documento, a rolagem fica e o foco do erro é decidido aqui.

export const NAVEGACAO_DO_PERIODO = { scroll: false } as const;

export type DecisaoDoPeriodo = { ok: true; href: string } | { ok: false; motivo: string; campo: CampoDoErroDoIntervalo };

export function enderecoDoPeriodo(
  caminho: string,
  preservar: Record<string, string | string[] | undefined> | undefined,
  nomes: NomesDoPeriodo,
  inicio: string | null,
  fim: string | null,
): string {
  const parametros = new URLSearchParams();
  for (const campo of parametrosOcultosDoSeletor(preservar, nomes)) parametros.set(campo.nome, campo.valor);
  if (inicio) parametros.set(nomes.inicio, inicio);
  if (fim) parametros.set(nomes.fim, fim);
  const consulta = parametros.toString();
  return consulta ? `${caminho}?${consulta}` : caminho;
}

/** max do início é o fim; sem fim, o limite geral. min do fim é o início; sem início, o limite geral. */
export function limitesCruzados(geral: { min: string; max: string }, inicio: string, fim: string): { inicio: { min: string; max: string }; fim: { min: string; max: string } } {
  const dia = (texto: string) => (/^\d{4}-\d{2}-\d{2}$/.test(texto) ? texto : "");
  const inicioDia = dia(inicio);
  const fimDia = dia(fim);
  return {
    inicio: { min: geral.min, max: fimDia || geral.max },
    fim: { min: inicioDia || geral.min, max: geral.max },
  };
}

/** As duas datas vazias limpam o período. Datas inválidas não geram endereço. */
export function tratarEnvio(entrada: {
  inicio: string;
  fim: string;
  caminho: string;
  preservar?: Record<string, string | string[] | undefined>;
  nomes: NomesDoPeriodo;
  hoje: string;
}): DecisaoDoPeriodo {
  const inicio = entrada.inicio.trim();
  const fim = entrada.fim.trim();
  const leitura = lerIntervalo({ inicio, fim }, entrada.hoje, { mesAno: false });
  if (!leitura.ok) return { ok: false, motivo: leitura.motivo, campo: leitura.campo };
  if (leitura.origem === "ausente") return { ok: true, href: enderecoDoPeriodo(entrada.caminho, entrada.preservar, entrada.nomes, null, null) };
  return { ok: true, href: enderecoDoPeriodo(entrada.caminho, entrada.preservar, entrada.nomes, leitura.intervalo.inicio, leitura.intervalo.fim) };
}

/** O alerta recebe o foco; a navegação não acontece. */
export function concluirEnvio(decisao: DecisaoDoPeriodo, efeitos: { focar: () => void; navegar: (href: string) => void }): void {
  if (!decisao.ok) {
    efeitos.focar();
    return;
  }
  efeitos.navegar(decisao.href);
}
