import type { Pool, QueryResult } from "pg";
import { describe, expect, it } from "vitest";

import { chaveDaConsulta, desligarMemoDeConsultas, type MemoDeConsultas, novoMemoDeConsultas, PoolComConsultaUnica } from "../consulta-unica";
import { dbSobre } from "../database";

type Pedido = { consulta: unknown; valores: unknown[] | undefined; responder: (linhas: unknown[]) => void; falhar: (erro: Error) => void };

function poolFalso() {
  const pedidos: Pedido[] = [];
  let conexoes = 0;
  const pool = {
    query: (consulta: unknown, valores?: unknown[]) =>
      new Promise<QueryResult>((responder, falhar) => {
        pedidos.push({
          consulta,
          valores,
          responder: (linhas) => responder({ rows: linhas, rowCount: linhas.length, command: "SELECT", oid: 0, fields: [] }),
          falhar,
        });
      }),
    connect: async () => {
      conexoes += 1;
      return { release: () => undefined };
    },
  };
  return { pool: pool as unknown as Pool, pedidos, conexoes: () => conexoes };
}

function fachada(memo: MemoDeConsultas | null) {
  const falso = poolFalso();
  return { ...falso, leitura: new PoolComConsultaUnica(falso.pool, () => memo) };
}

describe("consulta única por renderização", () => {
  it("consulta idêntica vai uma vez só ao banco, inclusive com a primeira ainda a caminho", async () => {
    const { leitura, pedidos } = fachada(novoMemoDeConsultas());
    const primeira = leitura.query({ text: "select * from evento where id = $1" }, ["a"]);
    const segunda = leitura.query({ text: "select * from evento where id = $1" }, ["a"]);
    expect(pedidos).toHaveLength(1);

    pedidos[0]!.responder([{ id: "a", nome: "Evento" }]);
    expect((await primeira).rows).toEqual([{ id: "a", nome: "Evento" }]);
    expect((await segunda).rows).toEqual([{ id: "a", nome: "Evento" }]);

    // Depois de respondida também: a renderização inteira lê a mesma resposta.
    const terceira = await leitura.query({ text: "select * from evento where id = $1" }, ["a"]);
    expect(pedidos).toHaveLength(1);
    expect(terceira.rows).toEqual([{ id: "a", nome: "Evento" }]);
  });

  it("texto, parâmetro ou formato de linha diferente é outra consulta", () => {
    const { leitura, pedidos } = fachada(novoMemoDeConsultas());
    void leitura.query({ text: "select 1 where $1" }, ["a"]);
    void leitura.query({ text: "select 1 where $1" }, ["b"]);
    void leitura.query({ text: "select 2 where $1" }, ["a"]);
    void leitura.query({ text: "select 1 where $1", rowMode: "array" }, ["a"]);
    void leitura.query({ text: "select 1 where $1", values: ["a"] });
    expect(pedidos).toHaveLength(4);
  });

  it("cada leitora recebe as próprias linhas: alterar o que recebeu não muda o que a outra vê", async () => {
    const { leitura, pedidos } = fachada(novoMemoDeConsultas());
    const primeira = leitura.query("select nome from pessoa");
    const segunda = leitura.query("select nome from pessoa");
    pedidos[0]!.responder([{ nome: "Bia" }, { nome: "Ana" }]);

    const linhas = (await primeira).rows as { nome: string }[];
    linhas.sort((a, b) => a.nome.localeCompare(b.nome));
    linhas[0]!.nome = "Outra";
    expect((await segunda).rows).toEqual([{ nome: "Bia" }, { nome: "Ana" }]);
  });

  it("linha em formato de lista também é copiada", async () => {
    const { leitura, pedidos } = fachada(novoMemoDeConsultas());
    const primeira = leitura.query({ text: "select 1", rowMode: "array" });
    const segunda = leitura.query({ text: "select 1", rowMode: "array" });
    pedidos[0]!.responder([[1, "x"]]);
    ((await primeira).rows[0] as unknown[])[0] = 99;
    expect((await segunda).rows).toEqual([[1, "x"]]);
  });

  it("falha não fica guardada: quem pediu junto recebe o erro, a leitura seguinte tenta de novo", async () => {
    const { leitura, pedidos } = fachada(novoMemoDeConsultas());
    const primeira = leitura.query("select 1");
    const segunda = leitura.query("select 1");
    pedidos[0]!.falhar(new Error("caiu"));
    await expect(primeira).rejects.toThrow("caiu");
    await expect(segunda).rejects.toThrow("caiu");

    const terceira = leitura.query("select 1");
    expect(pedidos).toHaveLength(2);
    pedidos[1]!.responder([{ ok: true }]);
    expect((await terceira).rows).toEqual([{ ok: true }]);
  });

  it("sem memória (action, job, teste) tudo vai direto ao banco", () => {
    const { leitura, pedidos } = fachada(null);
    void leitura.query("select 1");
    void leitura.query("select 1");
    expect(pedidos).toHaveLength(2);
  });

  it("memória desligada (alguém vai escrever) esquece o que foi lido e para de lembrar", async () => {
    const memo = novoMemoDeConsultas();
    const { leitura, pedidos } = fachada(memo);
    const antes = leitura.query("select 1");
    pedidos[0]!.responder([{ n: 1 }]);
    await antes;

    desligarMemoDeConsultas(memo);
    void leitura.query("select 1");
    void leitura.query("select 1");
    expect(pedidos).toHaveLength(3);
    expect(memo.consultas.size).toBe(0);
  });

  it("memórias diferentes (duas requisições) não dividem resposta", () => {
    const memos = [novoMemoDeConsultas(), novoMemoDeConsultas()];
    let atual = 0;
    const falso = poolFalso();
    const leitura = new PoolComConsultaUnica(falso.pool, () => memos[atual]!);
    void leitura.query("select 1");
    atual = 1;
    void leitura.query("select 1");
    expect(falso.pedidos).toHaveLength(2);
  });

  it("parâmetro que não vira texto vai direto ao banco, sem comparar", () => {
    const circular: Record<string, unknown> = {};
    circular.eu = circular;
    expect(chaveDaConsulta("select $1", [circular])).toBeNull();
    expect(chaveDaConsulta("select $1", [10n])).toBe(chaveDaConsulta("select $1", [10n]));
    expect(chaveDaConsulta("select $1", [10n])).not.toBe(chaveDaConsulta("select $1", [11n]));

    const { leitura, pedidos } = fachada(novoMemoDeConsultas());
    void leitura.query("select $1", [circular]);
    void leitura.query("select $1", [circular]);
    expect(pedidos).toHaveLength(2);
  });

  it("a transação pega uma conexão do pool, sem passar pela memória", async () => {
    const { leitura, conexoes } = fachada(novoMemoDeConsultas());
    await leitura.connect();
    expect(conexoes()).toBe(1);
  });

  it("o Drizzle reconhece a fachada como pool e consulta por ela", async () => {
    // O Drizzle decide pelo nome da classe se abre a transação numa conexão própria: o nome não pode mudar no build.
    expect(PoolComConsultaUnica.name).toBe("PoolComConsultaUnica");
    expect(PoolComConsultaUnica.name).toContain("Pool");

    const { leitura, pedidos } = fachada(novoMemoDeConsultas());
    const db = dbSobre(leitura as unknown as Pool);
    // A consulta do Drizzle só sai quando alguém espera por ela.
    const juntas = Promise.all([db.execute("select 1 as n"), db.execute("select 1 as n")]);
    await new Promise((seguir) => setImmediate(seguir));
    expect(pedidos).toHaveLength(1);
    pedidos[0]!.responder([{ n: 1 }]);
    const [uma, outra] = await juntas;
    expect(uma.rows).toEqual([{ n: 1 }]);
    expect(outra.rows).toEqual([{ n: 1 }]);
  });
});
