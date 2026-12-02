import type { Pool, PoolClient, QueryResult } from "pg";

import { type CadastrosLembrados, ehLeituraDeCadastro } from "./cadastros-lembrados";

// Consulta idêntica na mesma renderização vai uma vez só ao banco.
//
// Uma tela é montada por vários fluxos (layout, página, trilha, caronas, voos...), e cada um relê o que precisa: o
// evento, as funções, as convocações. Na Escala do evento, 12 das 31 consultas eram repetição exata de outra da mesma
// renderização; no Resumo, 16 das 34. O banco responde cada uma em menos de 1 ms, mas o servidor do app fica longe
// dele e cada ida e volta custa ~115 ms.
//
// A fachada fica na frente do pool de LEITURA. Mesmo texto, mesmos parâmetros e mesmo formato de linha = a mesma
// resposta, inclusive para quem pede enquanto a primeira ainda está a caminho. A memória é da renderização (quem
// entrega é o chamador, com o cache() do React): nada passa de uma requisição para outra, nem da server action para
// a tela que ela redesenha. Fora de uma renderização (action, job, teste) não há memória e tudo vai direto ao banco.

export type MemoDeConsultas = { consultas: Map<string, Promise<QueryResult>>; ligado: boolean };

export function novoMemoDeConsultas(): MemoDeConsultas {
  return { consultas: new Map(), ligado: true };
}

/** A partir daqui esta renderização lê tudo do banco de novo (alguém vai escrever: o que foi lido antes pode mudar). */
export function desligarMemoDeConsultas(memo: MemoDeConsultas): void {
  memo.ligado = false;
  memo.consultas.clear();
}

type Consulta = string | { text: string; values?: unknown[]; rowMode?: string };

/** Nulo = não dá para comparar com segurança (parâmetro que não vira texto): vai direto ao banco. */
export function chaveDaConsulta(consulta: Consulta, valores?: unknown[]): string | null {
  const texto = typeof consulta === "string" ? consulta : consulta.text;
  const formato = typeof consulta === "string" ? "" : (consulta.rowMode ?? "");
  const parametros = valores ?? (typeof consulta === "string" ? undefined : consulta.values) ?? [];
  try {
    return JSON.stringify([texto, formato, parametros], (_chave, valor: unknown) => (typeof valor === "bigint" ? `${valor}n` : valor));
  } catch {
    return null;
  }
}

/** Cada leitora recebe a lista e as linhas dela: ordenar ou alterar o que recebeu não muda o que a outra vê. */
function copiaPara<T extends QueryResult>(resultado: T): T {
  return { ...resultado, rows: resultado.rows.map((linha: unknown) => (Array.isArray(linha) ? [...linha] : { ...(linha as object) })) };
}

/**
 * O que o Drizzle usa de um pool: `query` (consulta avulsa) e `connect` (transação). A transação passa direto: lá
 * dentro nada é lembrado.
 */
export class PoolComConsultaUnica {
  constructor(
    private readonly pool: Pool,
    private readonly memoAtual: () => MemoDeConsultas | null,
    /** Opcional: cadastros lembrados entre requisições (cadastros-lembrados.ts). Só valem dentro de uma renderização. */
    private readonly cadastros: CadastrosLembrados | null = null,
  ) {}

  connect(): Promise<PoolClient> {
    return this.pool.connect();
  }

  query(consulta: Consulta, valores?: unknown[]): Promise<QueryResult> {
    const direto = () => (this.pool.query as (consulta: Consulta, valores?: unknown[]) => Promise<QueryResult>)(consulta, valores);
    const memo = this.memoAtual();
    const chave = memo?.ligado ? chaveDaConsulta(consulta, valores) : null;
    if (!memo || chave === null) return direto();

    let pedida = memo.consultas.get(chave);
    if (!pedida) {
      const texto = typeof consulta === "string" ? consulta : consulta.text;
      const nova = this.cadastros && ehLeituraDeCadastro(texto) ? this.cadastros.ler(chave, direto) : direto();
      pedida = nova;
      memo.consultas.set(chave, nova);
      // Falha não fica guardada: a próxima leitura tenta de novo.
      nova.catch(() => {
        if (memo.consultas.get(chave) === nova) memo.consultas.delete(chave);
      });
    }
    return pedida.then(copiaPara);
  }
}

// O Drizzle reconhece um pool pelo nome da classe (para abrir a transação numa conexão só). O build de produção pode
// encurtar nomes de classe: este fica fixo.
Object.defineProperty(PoolComConsultaUnica, "name", { value: "PoolComConsultaUnica" });
