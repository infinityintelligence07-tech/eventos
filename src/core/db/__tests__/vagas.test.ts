import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { criarDb } from "../database";
import { VAGAS, VAGAS_DO_POOLER } from "../vagas";

const raiz = path.resolve(import.meta.dirname, "../../..");
const fonte = (arquivo: string) => readFileSync(path.join(raiz, arquivo), "utf8");

describe("vagas de conexão em produção", () => {
  it("o pior caso do site e do worker juntos cabe no pooler, com vaga para o passo de migrations do deploy", () => {
    // O site abre leitura, escrita e o pool do ambiente. O worker abre o dele e a fila.
    // A sincronização de colaboradores não usa mais o pool do ambiente: a chamada da função vai em VAGAS.worker.
    // O processo do worker ainda carrega o pool do ambiente (client.ts); a folga continua no orçamento.
    const site = VAGAS.leitura + VAGAS.escrita + VAGAS.ambiente;
    const worker = VAGAS.worker + VAGAS.fila + VAGAS.ambiente;
    expect(site + worker).toBeLessThanOrEqual(VAGAS_DO_POOLER - 1);
    for (const vagas of Object.values(VAGAS)) expect(vagas).toBeGreaterThanOrEqual(2);
  });

  it("o pool respeita o limite pedido e não conecta antes de ser usado", async () => {
    const { pool } = criarDb("postgres://ninguem:nada@127.0.0.1:1/nenhum", "teste-de-vagas", { max: VAGAS.leitura });
    expect(pool.options.max).toBe(VAGAS.leitura);
    expect(pool.totalCount).toBe(0);
    await pool.end();
  });

  it("todo pool de produção é criado com o limite do orçamento, nunca com o padrão do pg (10)", () => {
    expect(fonte("core/db/client.ts")).toMatch(/criarDb\(config\.DATABASE_URL, "eventos-web", \{ max: modoComEntrarComo\(\) \? VAGAS_NO_BANCO_LOCAL : VAGAS\.ambiente \}\)/);
    expect(fonte("core/db/client.ts")).toMatch(/criarDb\(config\.WORKER_DATABASE_URL, "eventos-worker", \{ max: VAGAS\.worker \}\)/);
    expect(fonte("core/db/leitura.ts")).toMatch(/"eventos-web-leitura", \{ somenteLeitura: true, max: VAGAS\.leitura \}/);
    expect(fonte("fluxos/_base/banco.ts")).toMatch(/"eventos-web-escrita", \{ max: VAGAS\.escrita \}/);
    expect(fonte("core/jobs/boss.ts")).toMatch(/max: VAGAS\.fila,/);
  });

  it("nenhum outro ponto do app abre pool por conta própria", () => {
    // Quem precisar de mais um pool em produção tem de entrar no orçamento (vagas.ts) e nesta lista.
    const comCriarDb = ["core/db/client.ts", "core/db/leitura.ts", "fluxos/_base/banco.ts"];
    for (const arquivo of comCriarDb) expect(fonte(arquivo)).toContain("criarDb(");
    expect((fonte("core/db/client.ts").match(/criarDb\(/g) ?? []).length).toBe(2);
    expect((fonte("core/db/leitura.ts").match(/criarDb\(/g) ?? []).length).toBe(1);
    expect((fonte("fluxos/_base/banco.ts").match(/criarDb\(/g) ?? []).length).toBe(1);
  });
});
