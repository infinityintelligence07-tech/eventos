import { describe, expect, it, vi } from "vitest";

import { regrasVagasDaMigration } from "@/test/seeds";

import type { LinhaDaRegra } from "../../domain/plano-vagas";
import type { ConvocacaoContavel } from "../../domain/vagas";
import { type EventoParaVagas, gerarVagasDoEvento, type RepositorioVagas } from "../gerar-vagas";

const regras = regrasVagasDaMigration();

function repositorio(evento: EventoParaVagas | null, linhas: LinhaDaRegra[] = []) {
  const aplicar = vi.fn(async () => ({ funcoesNaoCadastradas: [] as string[] }));
  const repo: RepositorioVagas = {
    comEventoTravado: async (_id, trabalho) =>
      trabalho(evento ? { evento, linhasDaRegra: linhas, aplicar } : null),
  };
  return { repo, aplicar };
}

const confronto: EventoParaVagas = {
  id: "e1",
  status: "PLANEJADO",
  statusEscala: "SEM_ESCALA",
  regraVagas: regras.CONF,
  expectativaPublico: 300,
  pessoasNaFila: null,
  convocacoes: [],
};

describe("gerar vagas do evento", () => {
  it("fila vazia vale metade do público: nada fica pendente", async () => {
    const { repo } = repositorio(confronto);
    const resultado = await gerarVagasDoEvento(repo, "e1");
    expect(resultado.situacao).toBe("GERADA");
    if (resultado.situacao !== "GERADA") return;
    expect(resultado.pendencias).toEqual([]);
    expect(resultado.plano.inserir).toContainEqual({ funcao: "PAI_MAE", quantidade: 10 });
  });

  it("sem público e sem fila, a fila fica pendente", async () => {
    const { repo, aplicar } = repositorio({ ...confronto, expectativaPublico: null });
    const resultado = await gerarVagasDoEvento(repo, "e1");
    expect(resultado.situacao).toBe("GERADA");
    if (resultado.situacao !== "GERADA") return;
    expect(resultado.pendencias).toContainEqual({ funcao: "PAI_MAE", variavel: "pessoas_na_fila" });
    expect(aplicar).toHaveBeenCalledOnce();
  });

  it("escala devolvida volta a receber vagas", async () => {
    const { repo, aplicar } = repositorio({ ...confronto, statusEscala: "DEVOLVIDA" });
    expect((await gerarVagasDoEvento(repo, "e1")).situacao).toBe("GERADA");
    expect(aplicar).toHaveBeenCalledOnce();
  });

  it("não toca em escala aprovada nem em evento encerrado", async () => {
    for (const [mudanca, situacao] of [
      [{ statusEscala: "APROVADA" }, "ESCALA_APROVADA"],
      [{ statusEscala: "COMUNICADA" }, "ESCALA_APROVADA"],
      [{ statusEscala: "AGUARDANDO_APROVACAO" }, "ESCALA_APROVADA"],
      [{ status: "CANCELADO" }, "EVENTO_ENCERRADO"],
      [{ status: "CONCLUIDO" }, "EVENTO_ENCERRADO"],
    ] as const) {
      const { repo, aplicar } = repositorio({ ...confronto, ...mudanca });
      expect((await gerarVagasDoEvento(repo, "e1")).situacao).toBe(situacao);
      expect(aplicar).not.toHaveBeenCalled();
    }
  });

  it("evento inexistente, regra inválida e nada a mudar", async () => {
    expect((await gerarVagasDoEvento(repositorio(null).repo, "x")).situacao).toBe("NAO_ENCONTRADO");

    const invalida = repositorio({ ...confronto, regraVagas: { funcoes: [{ funcao: "DJ", formula: "(" }] } });
    expect(await gerarVagasDoEvento(invalida.repo, "e1")).toMatchObject({ situacao: "REGRA_INVALIDA" });

    const semRegra = repositorio({ ...confronto, regraVagas: {} });
    expect((await gerarVagasDoEvento(semRegra.repo, "e1")).situacao).toBe("SEM_MUDANCA");
    expect(semRegra.aplicar).not.toHaveBeenCalled();
  });

  it("Staff desconta o apoio distinto e não reescreve linha confirmada", async () => {
    const apoio: ConvocacaoContavel[] = [
      { pessoaId: "ana", funcao: "DJ", status: "ACEITA" },
      { pessoaId: "ana", funcao: "FOTOGRAFO", status: "ACEITA" },
      { pessoaId: "bia", funcao: "SOCIAL_MEDIA", status: "RECUSADA" },
    ];
    const asm: EventoParaVagas = {
      id: "e1",
      status: "PLANEJADO",
      statusEscala: "RASCUNHO",
      regraVagas: regras.ASM,
      expectativaPublico: 100,
      pessoasNaFila: null,
      convocacoes: apoio,
    };
    const aberto = repositorio(asm);
    const gerado = await gerarVagasDoEvento(aberto.repo, "e1");
    expect(gerado.situacao).toBe("GERADA");
    if (gerado.situacao !== "GERADA") return;
    expect(gerado.plano.inserir).toContainEqual({ funcao: "STAFF", quantidade: 3 });

    const confirmado = repositorio(asm, [
      { id: "staff", funcao: "STAFF", quantidade: 4, convocacoes: 0, confirmada: true },
    ]);
    const mantido = await gerarVagasDoEvento(confirmado.repo, "e1");
    expect(mantido.situacao).toBe("GERADA");
    if (mantido.situacao !== "GERADA") return;
    expect(mantido.plano.atualizar.find((item) => item.funcao === "STAFF")).toBeUndefined();
    expect(mantido.plano.avisos.join(" ")).toContain("STAFF");
  });

  it("função desligada sai da geração; Treinador entra só com a lista e a quantidade", async () => {
    const asm: EventoParaVagas = {
      id: "e1",
      status: "PLANEJADO",
      statusEscala: "RASCUNHO",
      regraVagas: regras.ASM,
      expectativaPublico: 100,
      pessoasNaFila: null,
      convocacoes: [],
      funcoesHabilitadas: ["STAFF_LIDER", "STAFF", "TREINADOR"],
      vagasTreinador: 4,
    };
    const gerado = await gerarVagasDoEvento(repositorio(asm).repo, "e1");
    expect(gerado.situacao).toBe("GERADA");
    if (gerado.situacao !== "GERADA") return;
    expect(gerado.plano.inserir.map((item) => item.funcao)).toEqual(["STAFF_LIDER", "STAFF", "TREINADOR"]);
    expect(gerado.plano.inserir).toContainEqual({ funcao: "TREINADOR", quantidade: 4 });

    const comGente = repositorio(
      { ...asm, funcoesHabilitadas: ["STAFF_LIDER", "STAFF"], vagasTreinador: 4 },
      [{ id: "dj", funcao: "DJ", quantidade: 1, convocacoes: 1 }],
    );
    const mantido = await gerarVagasDoEvento(comGente.repo, "e1");
    expect(mantido.situacao).toBe("GERADA");
    if (mantido.situacao !== "GERADA") return;
    expect(mantido.plano.remover).toEqual([]);
    expect(mantido.plano.inserir.map((item) => item.funcao)).not.toContain("TREINADOR");
    expect(mantido.plano.avisos.join(" ")).toContain("DJ");
  });
});
