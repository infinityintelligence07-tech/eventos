import { describe, expect, it, vi } from "vitest";

import type { MeuCadastro } from "../../domain/meu-cadastro";
import { ConflitoDeCadastroError } from "../../domain/patch-booleano";
import { atualizarMeuCadastro, type RepositorioMeuCadastro } from "../meu-cadastro";

const ID = "7e570000-0000-7000-8000-000000000001";
const AGORA = new Date("2026-12-08T15:00:00Z");

const dados: MeuCadastro & { pessoaId: string; coordenadas: null } = {
  pessoaId: ID,
  poloCodigo: "CPS",
  sexo: "F",
  camisetaModelo: "BABY_LOOK",
  camisetaTamanho: "M",
  funcoes: [],
  cep: "13015001",
  logradouro: null,
  numero: null,
  bairro: null,
  cidade: "Campinas",
  uf: "SP",
  temCarro: "NAO",
  lugares: null,
  consumoKmL: null,
  possuiCamiseta: { antes: false, depois: true },
  coordenadas: null,
};

function repositorio(parcial: Partial<RepositorioMeuCadastro> = {}): RepositorioMeuCadastro {
  return {
    travarStaff: async () => ({ nome: "Ana" }),
    funcoesAtivas: async () => [],
    salvarPerfil: async () => 1,
    substituirFuncoes: async () => undefined,
    salvarVeiculo: async () => undefined,
    removerVeiculo: async () => undefined,
    salvarCoordenadas: async () => undefined,
    perfilAtual: async () => ({
      sexo: "F",
      camisetaModelo: "BABY_LOOK",
      camisetaTamanho: "M",
      possuiCamiseta: false,
      fezConfronto: true,
      temCnpj: true,
    }),
    funcoesDaPessoa: async () => [],
    veiculoAtual: async () => null,
    registrar: async () => undefined,
    poloPorCodigo: async () => "polo-1",
    funcoesComId: async () => [],
    localAtual: async () => ({ poloId: "polo-1", cep: "13015001", cidade: "Campinas", uf: "SP" }),
    salvarLocal: async () => undefined,
    marcarRevisado: async () => undefined,
    ...parcial,
  };
}

describe("Meu cadastro não regrava o booleano alheio", () => {
  it("grava só a camiseta e o registro leva o nome, com pelaPropriaPessoa", async () => {
    const salvarPerfil = vi.fn(async () => 1);
    const registrar = vi.fn(async () => undefined);
    await atualizarMeuCadastro(repositorio({ salvarPerfil, registrar }), dados, { usuarioId: "usuario-1", instante: AGORA });
    expect(salvarPerfil).toHaveBeenCalledWith({
      pessoaId: ID,
      instante: AGORA,
      booleanos: [{ campo: "possuiCamiseta", antes: false, depois: true }],
    });
    expect(registrar).toHaveBeenCalledWith({
      pessoaId: ID,
      acao: "CADASTRO_REVISADO",
      usuarioId: "usuario-1",
      dados: { campos: ["possuiCamiseta"], pelaPropriaPessoa: true },
    });
    expect(JSON.stringify(registrar.mock.calls)).not.toMatch(/antes|depois|temCnpj/);
  });

  it("compare-and-set com 0 linhas desfaz antes do registro", async () => {
    const registrar = vi.fn(async () => undefined);
    await expect(atualizarMeuCadastro(repositorio({ salvarPerfil: async () => 0, registrar }), dados, { usuarioId: "usuario-1", instante: AGORA })).rejects.toBeInstanceOf(
      ConflitoDeCadastroError,
    );
    expect(registrar).not.toHaveBeenCalled();
  });
});
