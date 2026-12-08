import { describe, expect, it, vi } from "vitest";

import type { Ator } from "@/core/autorizacao";
import { redactSensitive } from "@/core/logging/redact";

const capturado = vi.hoisted(() => ({
  chamadas: [] as unknown[][],
  ator: null as Ator | null,
}));

vi.mock("@/core/logging", () => ({
  logger: {
    warn: (...args: unknown[]) => {
      capturado.chamadas.push(args);
    },
    error: () => undefined,
    info: () => undefined,
    debug: () => undefined,
    fatal: () => undefined,
  },
}));

vi.mock("@/app/(time)/_servidor/usuario-atual", () => ({
  obterAtor: async () => capturado.ator,
}));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { salvarFuncoesHabilitadas } = await import("../acoes");

const USUARIO = "11111111-1111-4111-8111-111111111111";
const NOME = "Nome Que Nao Pode Vazar";
const EMAIL = "nao-vaza@exemplo.test";
const SENTINELA = "CODIGO_SENTINELA_XYZ";
const TIPO = "22222222-2222-4222-8222-222222222222";

function lider(): Ator {
  return { usuarioId: USUARIO, pessoaId: null, nome: NOME, email: EMAIL, perfis: ["EVENTOS_LIDER"], origem: "LOCAL" };
}

function formulario(quantidade: number): FormData {
  const form = new FormData();
  form.append("tipoEventoId", TIPO);
  for (let indice = 0; indice < quantidade; indice++) form.append("codigos", indice === 0 ? SENTINELA : `F${indice}`);
  return form;
}

describe("teto do formulário da lista de funções", () => {
  it("acima de 400 registra o id, a contagem e o motivo, sem a lista nem dado pessoal", async () => {
    capturado.chamadas = [];
    capturado.ator = lider();
    const resultado = await salvarFuncoesHabilitadas({ ok: true }, formulario(401));
    expect(resultado.ok).toBe(false);
    expect(capturado.chamadas).toHaveLength(1);
    const texto = JSON.stringify(capturado.chamadas.map(([dados, mensagem]) => [redactSensitive(dados), mensagem]));
    expect(texto).toContain(USUARIO);
    expect(texto).toContain("401");
    expect(texto).toContain("ACIMA_DO_TETO_DO_FORMULARIO");
    expect(texto).not.toContain(SENTINELA);
    expect(texto).not.toContain("F200");
    expect(texto).not.toContain(NOME);
    expect(texto).not.toContain(EMAIL);
  });

  it("no teto a validação segue sem esse registro", async () => {
    capturado.chamadas = [];
    capturado.ator = lider();
    const form = new FormData();
    form.append("tipoEventoId", "nao-e-uuid");
    for (let indice = 0; indice < 400; indice++) form.append("codigos", indice === 0 ? SENTINELA : `F${indice}`);
    const resultado = await salvarFuncoesHabilitadas({ ok: true }, form);
    expect(resultado.ok).toBe(false);
    expect(capturado.chamadas).toEqual([]);
  });

  it("sem a permissão não lê a lista para registrar", async () => {
    capturado.chamadas = [];
    capturado.ator = { ...lider(), perfis: ["EVENTOS_TIME"] };
    const resultado = await salvarFuncoesHabilitadas({ ok: true }, formulario(401));
    expect(resultado.ok).toBe(false);
    const texto = JSON.stringify(capturado.chamadas.map(([dados, mensagem]) => [redactSensitive(dados), mensagem]));
    expect(texto).not.toContain("ACIMA_DO_TETO_DO_FORMULARIO");
    expect(texto).not.toContain(SENTINELA);
    expect(texto).not.toContain(NOME);
    expect(texto).not.toContain(EMAIL);
  });
});
