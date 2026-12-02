import type { Pool, QueryResult } from "pg";
import { describe, expect, it } from "vitest";

import { CADASTROS_LEMBRADOS, ehLeituraDeCadastro, lembrarCadastros } from "../cadastros-lembrados";
import { novoMemoDeConsultas, PoolComConsultaUnica } from "../consulta-unica";

const resposta = (linhas: unknown[]): QueryResult => ({ rows: linhas, rowCount: linhas.length, command: "SELECT", oid: 0, fields: [] });

function relogio(inicio = 1_000_000) {
  let agora = inicio;
  return { agora: () => agora, passar: (ms: number) => void (agora += ms) };
}

function cadastros(tempo = relogio()) {
  return { tempo, lembrados: lembrarCadastros({ ttlMs: 30_000, quarentenaMs: 10_000, limite: 3, agora: tempo.agora }) };
}

describe("o que conta como leitura de cadastro", () => {
  it("aceita a leitura simples de uma tabela da lista, como o Drizzle escreve", () => {
    expect(ehLeituraDeCadastro('select "codigo", "nome" from "core"."polo" where ("core"."polo"."deleted_at" is null and "core"."polo"."ativo" = $1) order by "core"."polo"."nome"')).toBe(true);
    expect(ehLeituraDeCadastro('select "sigla", "nome" from "eventos"."tipo_evento" where "eventos"."tipo_evento"."ativo" = $1')).toBe(true);
    expect(ehLeituraDeCadastro('select "chave", "valor" from "eventos"."configuracao" where "eventos"."configuracao"."chave" in ($1, $2)')).toBe(true);
    expect(ehLeituraDeCadastro('select "id", "tipo", "nome", "corpo" from "eventos"."modelo_copy"')).toBe(true);
    expect(ehLeituraDeCadastro("select f.id, f.nome from eventos.funcao f where f.ativo order by f.nome limit 50")).toBe(true);
  });

  it("recusa tabela fora da lista e tabela sem esquema", () => {
    expect(ehLeituraDeCadastro('select "id" from "eventos"."evento" where "id" = $1')).toBe(false);
    expect(ehLeituraDeCadastro('select "id" from "core"."pessoa"')).toBe(false);
    expect(ehLeituraDeCadastro("select codigo from polo")).toBe(false);
  });

  it("recusa o que toca outra tabela: junção, subconsulta, lista com vírgula, união, CTE", () => {
    expect(ehLeituraDeCadastro('select f."nome" from "eventos"."funcao" f inner join "eventos"."escala" e on e.funcao_id = f.id')).toBe(false);
    expect(ehLeituraDeCadastro('select "nome" from "eventos"."funcao" where "id" in (select funcao_id from eventos.escala)')).toBe(false);
    expect(ehLeituraDeCadastro('select f.nome from "eventos"."funcao" f, "eventos"."escala" e where e.funcao_id = f.id')).toBe(false);
    expect(ehLeituraDeCadastro('select "nome" from "eventos"."funcao" union select nome from eventos.evento')).toBe(false);
    expect(ehLeituraDeCadastro('with f as (select 1) select "nome" from "eventos"."funcao"')).toBe(false);
    expect(ehLeituraDeCadastro('select (select count(*) from eventos.evento) as n, "nome" from "eventos"."funcao"')).toBe(false);
  });

  it("recusa o que muda com o tempo, trava de linha e mais de um comando", () => {
    expect(ehLeituraDeCadastro('select "nome" from "eventos"."regra_custo" where "vigente_ate" > now()')).toBe(false);
    expect(ehLeituraDeCadastro('select "nome" from "eventos"."regra_custo" where "vigente_ate" > current_date')).toBe(false);
    expect(ehLeituraDeCadastro('select "valor" from "eventos"."configuracao" where "chave" = $1 for update')).toBe(false);
    expect(ehLeituraDeCadastro('select "nome" from "eventos"."funcao"; select 1')).toBe(false);
    expect(ehLeituraDeCadastro('update "eventos"."funcao" set "nome" = $1')).toBe(false);
  });

  it("a lista de tabelas é a combinada", () => {
    expect([...CADASTROS_LEMBRADOS.tabelas].sort()).toEqual(["core.polo", "eventos.configuracao", "eventos.funcao", "eventos.modelo_copy", "eventos.regra_custo", "eventos.tipo_evento"]);
    expect(CADASTROS_LEMBRADOS.ttlMs).toBeLessThanOrEqual(60_000);
  });
});

describe("cadastros lembrados entre requisições", () => {
  it("dentro do prazo responde sem ir ao banco; depois dele, busca de novo", async () => {
    const { tempo, lembrados } = cadastros();
    let idas = 0;
    const buscar = async () => resposta([{ n: ++idas }]);

    expect((await lembrados.ler("a", buscar)).rows).toEqual([{ n: 1 }]);
    tempo.passar(29_000);
    expect((await lembrados.ler("a", buscar)).rows).toEqual([{ n: 1 }]);
    tempo.passar(2_000);
    expect((await lembrados.ler("a", buscar)).rows).toEqual([{ n: 2 }]);
    expect(idas).toBe(2);
  });

  it("cada leitora recebe uma cópia inteira: mexer no valor não muda a próxima leitura", async () => {
    const { lembrados } = cadastros();
    const buscar = async () => resposta([{ chave: "prazos", valor: { dias: [1, 2] } }]);
    const primeira = await lembrados.ler("a", buscar);
    (primeira.rows[0] as { valor: { dias: number[] } }).valor.dias.push(99);
    expect((await lembrados.ler("a", buscar)).rows).toEqual([{ chave: "prazos", valor: { dias: [1, 2] } }]);
  });

  it("quem vai gravar apaga tudo, e nada é guardado durante a quarentena", async () => {
    const { tempo, lembrados } = cadastros();
    let idas = 0;
    const buscar = async () => resposta([{ n: ++idas }]);
    await lembrados.ler("a", buscar);

    lembrados.esquecer();
    expect((await lembrados.ler("a", buscar)).rows).toEqual([{ n: 2 }]);
    // Ainda na quarentena: a gravação pode não ter terminado, então cada leitura vai ao banco.
    tempo.passar(9_000);
    expect((await lembrados.ler("a", buscar)).rows).toEqual([{ n: 3 }]);
    // Passou: volta a lembrar.
    tempo.passar(2_000);
    expect((await lembrados.ler("a", buscar)).rows).toEqual([{ n: 4 }]);
    expect((await lembrados.ler("a", buscar)).rows).toEqual([{ n: 4 }]);
  });

  it("falha não fica guardada", async () => {
    const { lembrados } = cadastros();
    await expect(lembrados.ler("a", async () => Promise.reject(new Error("caiu")))).rejects.toThrow("caiu");
    expect((await lembrados.ler("a", async () => resposta([{ ok: true }]))).rows).toEqual([{ ok: true }]);
  });

  it("no teto, esvazia em vez de crescer sem fim", async () => {
    const { lembrados } = cadastros();
    let idas = 0;
    const buscar = async () => resposta([{ n: ++idas }]);
    for (const chave of ["a", "b", "c", "d"]) await lembrados.ler(chave, buscar);
    // "d" passou do teto de 3: tudo foi apagado antes de guardá-la, então "a" é buscada de novo.
    await lembrados.ler("a", buscar);
    expect(idas).toBe(5);
  });
});

describe("a fachada de leitura com cadastros lembrados", () => {
  function fachada() {
    const consultas: string[] = [];
    const pool = {
      query: async (consulta: string | { text: string }) => {
        const texto = typeof consulta === "string" ? consulta : consulta.text;
        consultas.push(texto);
        return resposta([{ texto }]);
      },
    } as unknown as Pool;
    const tempo = relogio();
    const lembrados = lembrarCadastros({ ttlMs: 30_000, quarentenaMs: 10_000, limite: 50, agora: tempo.agora });
    let memo: ReturnType<typeof novoMemoDeConsultas> | null = novoMemoDeConsultas();
    const leitura = new PoolComConsultaUnica(pool, () => memo, lembrados);
    return { leitura, consultas, lembrados, novaRenderizacao: () => void (memo = novoMemoDeConsultas()), foraDeRenderizacao: () => void (memo = null) };
  }

  const POLOS = 'select "codigo", "nome" from "core"."polo" where "core"."polo"."ativo" = $1';
  const EVENTOS = 'select "id" from "eventos"."evento" where "id" = $1';

  it("cadastro vale de uma renderização para a outra; o resto vai ao banco em cada uma", async () => {
    const { leitura, consultas, novaRenderizacao } = fachada();
    await leitura.query({ text: POLOS }, [true]);
    await leitura.query({ text: EVENTOS }, ["a"]);
    novaRenderizacao();
    await leitura.query({ text: POLOS }, [true]);
    await leitura.query({ text: EVENTOS }, ["a"]);
    expect(consultas).toEqual([POLOS, EVENTOS, EVENTOS]);
  });

  it("parâmetro diferente é outra resposta", async () => {
    const { leitura, consultas, novaRenderizacao } = fachada();
    await leitura.query({ text: POLOS }, [true]);
    novaRenderizacao();
    await leitura.query({ text: POLOS }, [false]);
    expect(consultas).toHaveLength(2);
  });

  it("depois de alguém pedir o banco de escrita, a renderização seguinte lê o cadastro do banco", async () => {
    const { leitura, consultas, lembrados, novaRenderizacao } = fachada();
    await leitura.query({ text: POLOS }, [true]);
    lembrados.esquecer();
    novaRenderizacao();
    await leitura.query({ text: POLOS }, [true]);
    expect(consultas).toEqual([POLOS, POLOS]);
  });

  it("fora de uma renderização (action, job) nada é lembrado", async () => {
    const { leitura, consultas, foraDeRenderizacao } = fachada();
    await leitura.query({ text: POLOS }, [true]);
    foraDeRenderizacao();
    await leitura.query({ text: POLOS }, [true]);
    await leitura.query({ text: POLOS }, [true]);
    expect(consultas).toHaveLength(3);
  });
});
