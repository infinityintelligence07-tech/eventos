import type { QueryResult } from "pg";

// Cadastros lembrados por alguns segundos entre uma requisição e outra.
//
// Polos, tipos de evento, funções, modelos de copy, regras de custo e a configuração mudam raramente e eram relidos a
// cada clique (medido em produção desde 22/10: tipo_evento 34 mil leituras, polo 34 mil, regra_custo 30 mil). De 5 a
// 7 consultas de um clique no Calendário, em Escalas ou em Pessoas, 2 ou 3 eram só isso, e cada ida ao banco custa
// ~115 ms a partir do servidor do app.
//
// Só entra aqui a consulta que lê UMA tabela da lista, sem junção, subconsulta nem função que muda com o tempo
// (`ehLeituraDeCadastro`); todo o resto vai ao banco como sempre. O que pode ficar velho:
//   - quem grava pelo site: a memória é apagada quando alguém pede o banco de escrita, e nada é guardado nos
//     segundos seguintes (a gravação ainda pode não ter terminado);
//   - quem grava por fora deste processo (worker, sincronização, SQL na mão): as telas veem em até `ttlMs`.

export const CADASTROS_LEMBRADOS = {
  tabelas: ["core.polo", "eventos.tipo_evento", "eventos.funcao", "eventos.modelo_copy", "eventos.regra_custo", "eventos.configuracao"],
  /** Quanto tempo uma resposta vale. */
  ttlMs: 30_000,
  /** Depois de alguém pedir o banco de escrita, por quanto tempo nada é guardado. */
  quarentenaMs: 10_000,
  /** Teto de respostas guardadas (cada combinação de consulta e parâmetros é uma). */
  limite: 200,
} as const;

const FORMA = /^\s*select\s[^;]*?\sfrom\s+"?([a-z_]+)"?\."?([a-z_]+)"?(?:\s+(?:as\s+)?"?[a-z_]+"?)?\s*(?:where\b|order\s+by\b|limit\b|$)/i;
const OUTRA_LEITURA = /\b(?:join|union|intersect|except|lateral|with)\b|\(\s*select\b|;/i;
const MUDA_COM_O_TEMPO = /\b(?:now|clock_timestamp|statement_timestamp|transaction_timestamp|timeofday|random|nextval|currval|current_date|current_time|current_timestamp|localtime|localtimestamp)\b|\bfor\s+(?:update|share|no\s+key|key)\b/i;

/** A consulta lê uma única tabela de cadastro, sem nada que dependa de outra tabela ou da hora. */
export function ehLeituraDeCadastro(texto: string, tabelas: readonly string[] = CADASTROS_LEMBRADOS.tabelas): boolean {
  const forma = FORMA.exec(texto);
  if (!forma) return false;
  if (!tabelas.includes(`${forma[1]!.toLowerCase()}.${forma[2]!.toLowerCase()}`)) return false;
  if ((texto.match(/\bfrom\b/gi) ?? []).length !== 1) return false;
  return !OUTRA_LEITURA.test(texto) && !MUDA_COM_O_TEMPO.test(texto);
}

export type CadastrosLembrados = {
  /** A resposta guardada para a chave, ou a de `buscar` (que fica guardada). Cada leitora recebe a própria cópia. */
  ler(chave: string, buscar: () => Promise<QueryResult>): Promise<QueryResult>;
  /** Alguém vai gravar: apaga tudo e não guarda nada pelos próximos segundos. */
  esquecer(): void;
};

/** Cópia inteira (o valor da configuração é um objeto): alterar o que recebeu não muda o que a próxima requisição lê. */
function copiaInteira<T extends QueryResult>(resultado: T): T {
  return { ...resultado, rows: structuredClone(resultado.rows) };
}

export function lembrarCadastros(opcoes: { ttlMs: number; quarentenaMs: number; limite: number; agora?: () => number }): CadastrosLembrados {
  const agora = opcoes.agora ?? Date.now;
  const guardadas = new Map<string, { ate: number; resposta: Promise<QueryResult> }>();
  let semGuardarAte = 0;

  return {
    ler(chave, buscar) {
      const instante = agora();
      if (instante < semGuardarAte) return buscar();
      const guardada = guardadas.get(chave);
      if (guardada && guardada.ate > instante) return guardada.resposta.then(copiaInteira);

      if (guardadas.size >= opcoes.limite) guardadas.clear();
      const resposta = buscar();
      guardadas.set(chave, { ate: instante + opcoes.ttlMs, resposta });
      // Falha não fica guardada: a próxima leitura tenta de novo.
      resposta.catch(() => {
        if (guardadas.get(chave)?.resposta === resposta) guardadas.delete(chave);
      });
      return resposta.then(copiaInteira);
    },
    esquecer() {
      guardadas.clear();
      semGuardarAte = agora() + opcoes.quarentenaMs;
    },
  };
}
