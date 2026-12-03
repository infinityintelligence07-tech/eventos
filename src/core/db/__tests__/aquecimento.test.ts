import { afterEach, describe, expect, it, vi } from "vitest";

import { manterAquecido, type PoolAquecivel } from "../aquecimento";
import { CONEXAO_PARADA_MS } from "../database";
import { AQUECIMENTO, VAGAS } from "../vagas";

function poolFalso(inicial: Partial<PoolAquecivel> = {}) {
  const estado = { waitingCount: 0, ending: false, ...inicial };
  const consultas: string[] = [];
  const pool = {
    query: async (texto: string) => {
      consultas.push(texto);
      return {};
    },
    get waitingCount() {
      return estado.waitingCount;
    },
    get ending() {
      return estado.ending;
    },
  } satisfies PoolAquecivel;
  return { pool, consultas, estado };
}

const OPCOES = { conexoes: 2, intervaloMs: 1_000, janelaDeUsoMs: 10_000 };

describe("aquecimento do pool", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("não abre conexão antes do primeiro uso de verdade", async () => {
    const { pool, consultas } = poolFalso();
    const aquecimento = manterAquecido(pool, OPCOES);
    await aquecimento.bater();
    expect(consultas).toEqual([]);
    aquecimento.parar();
  });

  it("depois do uso, cada batida manda um select 1 por conexão mantida, ao mesmo tempo", async () => {
    const emCurso: (() => void)[] = [];
    let simultaneas = 0;
    const pool: PoolAquecivel = {
      query: () =>
        new Promise((resolver) => {
          simultaneas += 1;
          emCurso.push(() => resolver({}));
        }),
      waitingCount: 0,
      ending: false,
    };
    const aquecimento = manterAquecido(pool, OPCOES);
    aquecimento.usado();
    const batida = aquecimento.bater();
    // As duas saem antes de qualquer uma voltar: é o que faz o pool usar duas conexões diferentes.
    expect(simultaneas).toBe(2);
    // Batida em curso não empilha outra.
    await aquecimento.bater();
    expect(simultaneas).toBe(2);
    for (const terminar of emCurso) terminar();
    await batida;
    aquecimento.parar();
  });

  it("para de bater depois da janela sem uso e volta quando alguém usa", async () => {
    let relogio = 0;
    const { pool, consultas } = poolFalso();
    const aquecimento = manterAquecido(pool, { ...OPCOES, agora: () => relogio });
    aquecimento.usado();
    relogio = 10_000;
    await aquecimento.bater();
    expect(consultas).toHaveLength(2);
    relogio = 10_001;
    await aquecimento.bater();
    expect(consultas).toHaveLength(2);
    aquecimento.usado();
    await aquecimento.bater();
    expect(consultas).toHaveLength(4);
    aquecimento.parar();
  });

  it("não bate com fila no pool, nem com o pool encerrando, e engole falha da batida", async () => {
    const { pool, consultas, estado } = poolFalso({ waitingCount: 1 });
    const aquecimento = manterAquecido(pool, OPCOES);
    aquecimento.usado();
    await aquecimento.bater();
    expect(consultas).toEqual([]);
    estado.waitingCount = 0;
    estado.ending = true;
    await aquecimento.bater();
    expect(consultas).toEqual([]);
    aquecimento.parar();

    const quebrado: PoolAquecivel = { query: () => Promise.reject(new Error("max clients reached")), waitingCount: 0, ending: false };
    const outro = manterAquecido(quebrado, OPCOES);
    outro.usado();
    await expect(outro.bater()).resolves.toBeUndefined();
    outro.parar();
  });

  it("o temporizador bate sozinho no intervalo e para com parar()", async () => {
    vi.useFakeTimers();
    const { pool, consultas } = poolFalso();
    const aquecimento = manterAquecido(pool, OPCOES);
    aquecimento.usado();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(consultas).toHaveLength(2);
    aquecimento.parar();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(consultas).toHaveLength(2);
  });

  it("os números de produção: bate antes de a conexão fechar e cabe nas vagas de leitura", () => {
    expect(AQUECIMENTO.intervaloMs).toBeLessThan(CONEXAO_PARADA_MS);
    expect(AQUECIMENTO.leitura).toBeGreaterThanOrEqual(1);
    expect(AQUECIMENTO.leitura).toBeLessThanOrEqual(VAGAS.leitura);
  });
});
