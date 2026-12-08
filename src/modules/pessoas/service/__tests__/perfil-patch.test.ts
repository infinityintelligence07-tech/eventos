import { describe, expect, it, vi } from "vitest";

import { ConflitoDeCadastroError, NadaAlteradoError } from "../../domain/patch-booleano";
import type { RepositorioPerfil } from "../perfil";
import { salvarPerfilDoStaff } from "../perfil";

const ID = "7e570000-0000-7000-8000-000000000001";
const AGORA = new Date("2026-12-08T15:00:00Z");
const AUTORIA = { usuarioId: "7e570000-0000-7000-8000-0000000000aa", instante: AGORA };

const perfilAtual = {
  sexo: "F",
  camisetaModelo: "CAMISETA",
  camisetaTamanho: "M",
  possuiCamiseta: false,
  fezConfronto: true,
  temCnpj: null,
};

function repositorio(parcial: Partial<RepositorioPerfil> = {}): RepositorioPerfil {
  return {
    travarStaff: async () => ({ nome: "Ana" }),
    funcoesAtivas: async () => [],
    salvarPerfil: async () => 1,
    substituirFuncoes: async () => undefined,
    salvarVeiculo: async () => undefined,
    removerVeiculo: async () => undefined,
    salvarCoordenadas: async () => undefined,
    perfilAtual: async () => perfilAtual,
    funcoesDaPessoa: async () => [],
    veiculoAtual: async () => null,
    registrar: async () => undefined,
    ...parcial,
  };
}

const pedido = {
  pessoaId: ID,
  sexo: "F" as const,
  camisetaModelo: "CAMISETA" as const,
  camisetaTamanho: "M" as const,
};

describe("salvar perfil com compare-and-set", () => {
  it("grava e registra só o nome do booleano que mudou", async () => {
    const salvarPerfil = vi.fn(async () => 1);
    const registrar = vi.fn(async () => undefined);
    const repo = repositorio({ salvarPerfil, registrar });
    await expect(
      salvarPerfilDoStaff(repo, { ...pedido, possuiCamiseta: { antes: false, depois: true }, fezConfronto: { antes: true, depois: true } }, AUTORIA),
    ).resolves.toEqual({ nome: "Ana" });
    expect(salvarPerfil).toHaveBeenCalledWith({
      pessoaId: ID,
      instante: AGORA,
      booleanos: [{ campo: "possuiCamiseta", antes: false, depois: true }],
    });
    expect(registrar).toHaveBeenCalledWith({
      pessoaId: ID,
      acao: "PERFIL_ALTERADO",
      usuarioId: AUTORIA.usuarioId,
      dados: { campos: ["possuiCamiseta"] },
    });
    expect(JSON.stringify(registrar.mock.calls)).not.toMatch(/antes|depois|false|true/);
  });

  it("não grava nem registra quando nada mudou", async () => {
    const salvarPerfil = vi.fn(async () => 1);
    const registrar = vi.fn(async () => undefined);
    const repo = repositorio({ salvarPerfil, registrar });
    await expect(salvarPerfilDoStaff(repo, { ...pedido, temCnpj: { antes: null, depois: null } }, AUTORIA)).rejects.toBeInstanceOf(NadaAlteradoError);
    expect(salvarPerfil).not.toHaveBeenCalled();
    expect(registrar).not.toHaveBeenCalled();
  });

  it("0 linhas no compare-and-set é conflito, sem registro", async () => {
    const registrar = vi.fn(async () => undefined);
    const repo = repositorio({ salvarPerfil: async () => 0, registrar });
    await expect(salvarPerfilDoStaff(repo, { ...pedido, possuiCamiseta: { antes: false, depois: true } }, AUTORIA)).rejects.toBeInstanceOf(ConflitoDeCadastroError);
    expect(registrar).not.toHaveBeenCalled();
  });
});
