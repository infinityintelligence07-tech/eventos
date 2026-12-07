import { describe, expect, it, vi } from "vitest";

import { EventoCanceladoError } from "../../domain/respostas";
import { registrarDisponibilidade, responderEnquete, type RepositorioEnquete } from "../enquete";

const AGORA = new Date("2026-11-01T15:00:00Z");
const FECHA = new Date("2026-11-20T02:59:00Z");

function repositorio(eventos: { id: string; status: string }[]): RepositorioEnquete {
  return {
    eventosExistentes: vi.fn(async () => []),
    criarEnquete: vi.fn(async () => "q1"),
    travarEnquete: vi.fn(async () => ({ fechaEm: FECHA, eventos })),
    alterarEnquete: vi.fn(async () => {}),
    encerrarEnquete: vi.fn(async () => true),
    staffAtivo: vi.fn(async () => ({ nome: "Ana" })),
    respostasDaPessoa: vi.fn(async () => new Map()),
    gravarResposta: vi.fn(async () => {}),
    apagarResposta: vi.fn(async () => {}),
    registrarMudanca: vi.fn(async () => {}),
    registrarSemMudanca: vi.fn(async () => {}),
    registrarEnquete: vi.fn(async () => {}),
  };
}

const pedido = { enqueteId: "q1", pessoaId: "p1", usuarioId: "u1", agora: AGORA };
const eventos = [
  { id: "vivo", status: "PLANEJADO" },
  { id: "caiu", status: "CANCELADO" },
];

describe("responderEnquete com evento cancelado", () => {
  it("recusa o cancelado com o status já carregado e não grava nem apaga", async () => {
    const repo = repositorio(eventos);
    await expect(responderEnquete(repo, { ...pedido, eventoIds: ["caiu"] })).rejects.toBeInstanceOf(EventoCanceladoError);
    await expect(responderEnquete(repo, { ...pedido, eventoIds: ["vivo", "caiu"] })).rejects.toBeInstanceOf(EventoCanceladoError);
    expect(repo.gravarResposta).not.toHaveBeenCalled();
    expect(repo.apagarResposta).not.toHaveBeenCalled();
    expect(repo.respostasDaPessoa).not.toHaveBeenCalled();
  });

  it("sem evento ativo, lista vazia não grava, não apaga e não registra conferência", async () => {
    const repo = repositorio([{ id: "caiu", status: "CANCELADO" }]);
    await expect(responderEnquete(repo, { ...pedido, eventoIds: [] })).rejects.toBeInstanceOf(EventoCanceladoError);
    expect(repo.gravarResposta).not.toHaveBeenCalled();
    expect(repo.apagarResposta).not.toHaveBeenCalled();
    expect(repo.registrarMudanca).not.toHaveBeenCalled();
    expect(repo.registrarSemMudanca).not.toHaveBeenCalled();
    expect(repo.respostasDaPessoa).not.toHaveBeenCalled();
  });

  it("caso feliz: grava só o evento que ainda aceita resposta", async () => {
    const repo = repositorio(eventos);
    await expect(responderEnquete(repo, { ...pedido, eventoIds: ["vivo"] })).resolves.toEqual({ podem: 1, total: 1, mudou: true });
    expect(repo.gravarResposta).toHaveBeenCalledTimes(1);
    expect(repo.gravarResposta).toHaveBeenCalledWith(expect.objectContaining({ eventoId: "vivo", disponivel: true, registradoPor: null }));
    expect(repo.apagarResposta).not.toHaveBeenCalled();
  });
});

describe("registrarDisponibilidade não apaga resposta de evento cancelado", () => {
  it("recusa sem resposta no cancelado e não apaga a linha", async () => {
    const repo = repositorio(eventos);
    await expect(registrarDisponibilidade(repo, { ...pedido, respostas: [{ eventoId: "caiu", resposta: "SEM_RESPOSTA" }] })).rejects.toBeInstanceOf(EventoCanceladoError);
    expect(repo.apagarResposta).not.toHaveBeenCalled();
    expect(repo.gravarResposta).not.toHaveBeenCalled();
    expect(repo.respostasDaPessoa).not.toHaveBeenCalled();
  });
});
