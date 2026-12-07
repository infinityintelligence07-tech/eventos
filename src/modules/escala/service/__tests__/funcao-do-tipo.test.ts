import { describe, expect, it, vi } from "vitest";

import { TransicaoInvalidaError } from "../../domain/erros";
import { adicionarVagaManual } from "../montar-escala";
import type { EventoTravado, RepositorioMontagem } from "../portas";

function repositorio(funcoesHabilitadas: readonly string[] | undefined) {
  const inserirLinha = vi.fn(async () => "esc-1");
  const evento: EventoTravado = {
    id: "e1",
    codigo: null,
    status: "PLANEJADO",
    statusEscala: "RASCUNHO",
    masterclass: true,
    regraVagas: {},
    funcoesHabilitadas,
    expectativaPublico: null,
    pessoasNaFila: null,
    dataInicio: "2026-12-01",
    dataFim: "2026-12-03",
  };
  const repo = {
    travarEvento: async () => evento,
    funcaoPorId: async () => ({ id: "f-dj", codigo: "DJ", nome: "DJ" }),
    linhasDoEvento: async () => [],
    inserirLinha,
    registrar: async () => {},
  } as unknown as RepositorioMontagem;
  return { repo, inserirLinha };
}

describe("adicionar função fora da lista do tipo", () => {
  const entrada = { eventoId: "e1", funcaoId: "f-dj", quantidade: 1, usuarioId: "u1", instante: new Date("2026-12-01T12:00:00Z") };

  it("recusa quando a lista do tipo não contém o código", async () => {
    const { repo, inserirLinha } = repositorio(["STAFF"]);
    await expect(adicionarVagaManual(repo, entrada)).rejects.toBeInstanceOf(TransicaoInvalidaError);
    expect(inserirLinha).not.toHaveBeenCalled();
  });

  it("aceita código da lista e recusa quando a lista não veio", async () => {
    const habilitada = repositorio(["DJ", "STAFF"]);
    await expect(adicionarVagaManual(habilitada.repo, entrada)).resolves.toMatchObject({ nomeDaFuncao: "DJ" });
    expect(habilitada.inserirLinha).toHaveBeenCalledOnce();

    const semLista = repositorio(undefined);
    await expect(adicionarVagaManual(semLista.repo, entrada)).rejects.toBeInstanceOf(TransicaoInvalidaError);
    expect(semLista.inserirLinha).not.toHaveBeenCalled();
  });
});
