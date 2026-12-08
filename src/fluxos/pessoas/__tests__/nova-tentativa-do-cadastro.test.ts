import { beforeEach, describe, expect, it, vi } from "vitest";

import { TentativaEsgotadaError } from "@/core/db/nova-tentativa";
import { meuCadastroSchema } from "@/modules/pessoas";

import { salvarMeuCadastro } from "../meu-cadastro";

const estado = vi.hoisted(() => ({ transacao: vi.fn() }));

vi.mock("@/fluxos/_base", () => ({
  bancoParaLeitura: async () => ({ execute: async () => ({ rows: [{ tem: false }] }) }),
  transacao: (...argumentos: unknown[]) => estado.transacao(...argumentos),
  RegraDeNegocioError: class RegraDeNegocioError extends Error {
    constructor(readonly mensagem: string) {
      super(mensagem);
      this.name = "RegraDeNegocioError";
    }
  },
}));

vi.mock("@/core/integrations/localizacao/localizacao", () => ({
  localizarEndereco: async () => ({ lat: -22.9, lng: -47.06 }),
  localizarCep: async () => null,
}));

function erro(codigo: string): Error {
  const causa = Object.assign(new Error(`falha ${codigo}: ana@exemplo.test`), { code: codigo });
  const externo = new Error("Failed query");
  externo.cause = causa;
  return externo;
}

const dados = meuCadastroSchema.parse({
  poloCodigo: "CPS",
  sexo: "F",
  camisetaModelo: "BABY_LOOK",
  camisetaTamanho: "M",
  funcoes: [],
  cep: "13015001",
  logradouro: "Rua A",
  numero: "10",
  cidade: "Campinas",
  uf: "SP",
  temCarro: "NAO",
});

const staff = {
  usuarioId: "7e570000-0000-7000-8000-000000000001",
  pessoaId: "7e570000-0000-7000-8000-0000000000a1",
  nome: "Ana",
  email: "ana@exemplo.test",
};
const ator = { usuarioId: staff.usuarioId, pessoaId: staff.pessoaId, origem: "SESSAO" as const };

describe("salvarMeuCadastro nova tentativa", () => {
  beforeEach(() => {
    estado.transacao.mockReset();
  });

  it.each(["40P01", "55P03"] as const)("%s refaz a transação uma vez e a segunda sobe sem e-mail", async (codigo) => {
    estado.transacao.mockRejectedValueOnce(erro(codigo)).mockResolvedValueOnce(undefined);
    await expect(salvarMeuCadastro(dados, staff, ator, new Date("2026-12-01T12:00:00Z"))).resolves.toEqual({ localizacao: "CALCULADA" });
    expect(estado.transacao).toHaveBeenCalledTimes(2);

    estado.transacao.mockReset();
    estado.transacao.mockRejectedValue(erro(codigo));
    await expect(salvarMeuCadastro(dados, staff, ator, new Date("2026-12-01T12:00:00Z"))).rejects.toBeInstanceOf(TentativaEsgotadaError);
    expect(estado.transacao).toHaveBeenCalledTimes(2);
    try {
      await salvarMeuCadastro(dados, staff, ator, new Date("2026-12-01T12:00:00Z"));
    } catch (subiu: unknown) {
      expect(subiu instanceof Error ? subiu.message : "").not.toContain("ana@exemplo.test");
    }
  });

  it("23505 não ganha nova tentativa", async () => {
    estado.transacao.mockRejectedValue(erro("23505"));
    await expect(salvarMeuCadastro(dados, staff, ator, new Date("2026-12-01T12:00:00Z"))).rejects.toThrow("Failed query");
    expect(estado.transacao).toHaveBeenCalledTimes(1);
  });
});
