import { randomUUID } from "node:crypto";

import { Client } from "pg";
import { PgBoss } from "pg-boss";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { TEST_DATABASE_URL } from "@/test/banco";

import { garantirFila } from "../fila";

// Com o pg-boss de verdade, num schema descartável: é o comportamento dele com fila que já existe que importa aqui.
describe.skipIf(!TEST_DATABASE_URL)("fila do worker: as opções valem também para a fila que já existe", () => {
  const schema = `pgboss_teste_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  let boss: PgBoss;
  let cliente: Client;

  const fila = async (nome: string) =>
    (await cliente.query(`select policy, expire_seconds, retry_limit, retry_delay from ${schema}.queue where name = $1`, [nome])).rows[0] as
      | { policy: string; expire_seconds: number; retry_limit: number; retry_delay: number }
      | undefined;

  beforeAll(async () => {
    boss = new PgBoss({ connectionString: TEST_DATABASE_URL!, schema, supervise: false, schedule: false, max: 2 });
    boss.on("error", () => undefined);
    await boss.start();
    cliente = new Client({ connectionString: TEST_DATABASE_URL! });
    await cliente.connect();
  }, 60_000);

  afterAll(async () => {
    await boss?.stop({ graceful: false });
    await cliente?.query(`drop schema if exists ${schema} cascade`);
    await cliente?.end();
  });

  it("cria a fila com as opções quando ela não existe", async () => {
    await garantirFila(boss, "nova", { policy: "exclusive", expireInSeconds: 1500, retryLimit: 2, retryDelay: 60 });
    expect(await fila("nova")).toEqual({ policy: "exclusive", expire_seconds: 1500, retry_limit: 2, retry_delay: 60 });
  });

  it("fila criada com limite de 10 minutos passa a ter o limite de agora", async () => {
    // Como a sincronização de turmas ficou em produção: criada com 600 s, e o código depois passou a pedir 1500 s.
    await boss.createQueue("antiga", { policy: "exclusive", expireInSeconds: 600, retryLimit: 2, retryDelay: 60 });
    await boss.createQueue("antiga", { policy: "exclusive", expireInSeconds: 1500, retryLimit: 2, retryDelay: 60 });
    expect(await fila("antiga")).toMatchObject({ expire_seconds: 600 });

    await garantirFila(boss, "antiga", { policy: "exclusive", expireInSeconds: 1500, retryLimit: 3, retryDelay: 300 });
    expect(await fila("antiga")).toEqual({ policy: "exclusive", expire_seconds: 1500, retry_limit: 3, retry_delay: 300 });
    // Rodar de novo (todo início do worker) não muda nada.
    await garantirFila(boss, "antiga", { policy: "exclusive", expireInSeconds: 1500, retryLimit: 3, retryDelay: 300 });
    expect(await fila("antiga")).toMatchObject({ expire_seconds: 1500 });
  });

  it("se a atualização falhar, a fila continua valendo e o worker não cai", async () => {
    const falho = { createQueue: boss.createQueue.bind(boss), updateQueue: async () => Promise.reject(new Error("sem permissão")) };
    await expect(garantirFila(falho, "antiga", { policy: "exclusive", expireInSeconds: 900 })).resolves.toBeUndefined();
    expect(await fila("antiga")).toMatchObject({ expire_seconds: 1500 });
  });
});
