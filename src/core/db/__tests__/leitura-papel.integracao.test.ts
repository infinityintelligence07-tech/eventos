import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { polo, usuario } from "@/core/db/schema/core";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";
import { comoLeitura, encerrarLeitura } from "@/test/leitura-papel";

// O bancoParaLeitura de produção devolve o pool de DATABASE_URL_LEITURA.
// No banco descartável o helper faz o mesmo papel (app_eventos_leitura), sem senha no cluster.
describe.skipIf(!TEST_DATABASE_URL)("leitura no papel app_eventos_leitura", () => {
  let banco: BancoDeTeste;

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
  }, 60_000);

  afterAll(async () => {
    if (!banco) return;
    await encerrarLeitura(banco.db);
    await banco.encerrar();
  });

  it("lê coluna concedida em core.polo e recebe 42501 em core.usuario.telefone", async () => {
    const leitura = comoLeitura(banco.db);
    const polos = await leitura.select({ id: polo.id }).from(polo);
    expect(Array.isArray(polos)).toBe(true);

    await expect(leitura.select({ telefone: usuario.telefone }).from(usuario)).rejects.toSatisfy((erro: unknown) => codigo(erro) === "42501");
  });
});

function codigo(erro: unknown): string | undefined {
  let atual: unknown = erro;
  for (let i = 0; i < 6 && atual && typeof atual === "object"; i += 1) {
    if ("code" in atual && typeof atual.code === "string") return atual.code;
    atual = "cause" in atual ? atual.cause : undefined;
  }
  return undefined;
}
