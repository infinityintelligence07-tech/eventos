import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

// eventos.logins_ativos_fora_do_iam(text[]) só lista. 22023 para nulo, vazio, em branco e acima de 5000.
// Roda no CI com TEST_DATABASE_URL. Sem banco local, o describe inteiro fica de fora.

function codigo(erro: unknown): string | undefined {
  const vistos = new Set<unknown>();
  let atual: unknown = erro;
  while (atual && typeof atual === "object" && !vistos.has(atual)) {
    vistos.add(atual);
    const valor = (atual as { code?: unknown }).code;
    if (typeof valor === "string" && /^[0-9A-Z]{5}$/.test(valor)) return valor;
    atual = atual instanceof Error ? atual.cause : (atual as { cause?: unknown }).cause;
  }
  return undefined;
}

describe.skipIf(!TEST_DATABASE_URL)("eventos.logins_ativos_fora_do_iam como app_eventos_worker", () => {
  let banco: BancoDeTeste;
  let fora = "";

  const chamar = (lista: string) => banco.comoPapel("app_eventos_worker", `select usuario_id from eventos.logins_ativos_fora_do_iam(${lista})`);

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    const dentro = ((await banco.sql(`insert into core.usuario (email, ativo) values ('dentro.iam@exemplo.test', true) returning id`)) as { id: string }[])[0]!;
    const ausente = ((await banco.sql(`insert into core.usuario (email, ativo) values ('fora.iam@exemplo.test', true) returning id`)) as { id: string }[])[0]!;
    await banco.sql(`insert into core.usuario (email, ativo) values ('inativo.iam@exemplo.test', false)`);
    await banco.sql(`insert into core.usuario (email, ativo, deleted_at) values ('apagado.iam@exemplo.test', true, now())`);
    fora = ausente.id;
    expect(dentro.id).not.toBe(fora);
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it.each([
    ["nula", "NULL::text[]"],
    ["vazia", "array[]::text[]"],
    ["em branco", "array['  ']::text[]"],
    ["item nulo", "array[NULL]::text[]"],
    ["acima de 5000", "(select array_agg('u' || g || '@exemplo.test') from generate_series(1, 5001) g)"],
  ])("lista %s devolve 22023", async (_caso, lista) => {
    await expect(chamar(lista)).rejects.toSatisfy((erro: unknown) => codigo(erro) === "22023");
  });

  it("uma lista válida devolve só o id do login ativo que ficou de fora", async () => {
    const linhas = (await chamar("array['dentro.iam@exemplo.test']::text[]")) as { usuario_id: string }[];
    expect(linhas.map((linha) => linha.usuario_id)).toContain(fora);
    expect(linhas).toHaveLength(1);
  });
});
