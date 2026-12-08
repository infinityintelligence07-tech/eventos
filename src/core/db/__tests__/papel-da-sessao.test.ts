import { describe, expect, it, vi } from "vitest";

import { logger } from "@/core/logging";

import {
  aplicarDecisaoDoPapel,
  decidirPapelDaSessao,
  lerPapelDaSessao,
  PapelDaSessaoError,
} from "../papel-da-sessao";

const SENHA = "segredo-super-secreto";
const URL = "postgresql://app_eventos:segredo-super-secreto@db.interno.example:6543/postgres";

describe("decidirPapelDaSessao", () => {
  it("produção com o papel certo segue", () => {
    expect(decidirPapelDaSessao({ modo: "PRODUCAO", esperado: "app_eventos_leitura", encontrado: "app_eventos_leitura" })).toEqual({
      acao: "seguir",
    });
    expect(decidirPapelDaSessao({ modo: "PRODUCAO", esperado: "app_eventos", encontrado: "app_eventos" })).toEqual({ acao: "seguir" });
    expect(decidirPapelDaSessao({ modo: "PRODUCAO", esperado: "app_eventos_worker", encontrado: "app_eventos_worker" })).toEqual({
      acao: "seguir",
    });
  });

  it("produção com papel errado recusa a subida", () => {
    expect(decidirPapelDaSessao({ modo: "PRODUCAO", esperado: "app_eventos_worker", encontrado: "postgres" })).toEqual({
      acao: "recusar",
      mensagem: "Papel da sessão inesperado: esperado app_eventos_worker, encontrado postgres.",
    });
    expect(decidirPapelDaSessao({ modo: "PRODUCAO", esperado: "app_eventos_leitura", encontrado: null })).toEqual({
      acao: "recusar",
      mensagem: "Papel da sessão inesperado: esperado app_eventos_leitura, encontrado nenhum.",
    });
  });

  it("local e teste com papel errado só avisam", () => {
    const mensagem = "Papel da sessão inesperado: esperado app_eventos_leitura, encontrado app_eventos.";
    expect(decidirPapelDaSessao({ modo: "LOCAL", esperado: "app_eventos_leitura", encontrado: "app_eventos" })).toEqual({
      acao: "avisar",
      mensagem,
    });
    expect(decidirPapelDaSessao({ modo: "TESTE", esperado: "app_eventos_leitura", encontrado: "app_eventos" })).toEqual({
      acao: "avisar",
      mensagem,
    });
    expect(decidirPapelDaSessao({ modo: "LOCAL", esperado: "app_eventos", encontrado: "app_eventos" })).toEqual({ acao: "seguir" });
    expect(decidirPapelDaSessao({ modo: "TESTE", esperado: "app_eventos_worker", encontrado: "app_eventos_worker" })).toEqual({
      acao: "seguir",
    });
  });

  it("a mensagem diz o papel esperado e o encontrado, sem URL, senha nem host", () => {
    const decisao = decidirPapelDaSessao({ modo: "PRODUCAO", esperado: "app_eventos", encontrado: "postgres" });
    expect(decisao).toEqual({ acao: "recusar", mensagem: "Papel da sessão inesperado: esperado app_eventos, encontrado postgres." });
    if (decisao.acao === "seguir") throw new Error("devia recusar");
    expect(decisao.mensagem).not.toContain(SENHA);
    expect(decisao.mensagem).not.toContain(URL);
    expect(decisao.mensagem).not.toContain("db.interno.example");
    expect(decisao.mensagem).not.toContain("6543");
    expect(decisao.mensagem).not.toContain("://");
    expect(decisao.mensagem).not.toContain("@");
  });
});

describe("aplicarDecisaoDoPapel", () => {
  it("recusar lança só a mensagem da decisão", () => {
    expect(() => aplicarDecisaoDoPapel({ acao: "recusar", mensagem: "Papel da sessão inesperado: esperado app_eventos, encontrado postgres." })).toThrow(
      PapelDaSessaoError,
    );
  });

  it("avisar não lança", () => {
    const aviso = vi.spyOn(logger, "warn").mockImplementation(() => undefined);
    expect(() => aplicarDecisaoDoPapel({ acao: "avisar", mensagem: "Papel da sessão inesperado: esperado app_eventos_leitura, encontrado postgres." })).not.toThrow();
    expect(aviso).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(aviso.mock.calls)).not.toContain(SENHA);
    aviso.mockRestore();
  });
});

describe("lerPapelDaSessao", () => {
  it("lê session_user uma vez e descarta o erro do driver", async () => {
    const query = vi.fn(async () => ({ rows: [{ papel: "app_eventos_leitura" }] }));
    await expect(lerPapelDaSessao({ query })).resolves.toBe("app_eventos_leitura");
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith("select session_user::text as papel");

    const falha = vi.fn(async () => {
      throw new Error(`connect ECONNREFUSED ${URL}`);
    });
    await expect(lerPapelDaSessao({ query: falha })).resolves.toBeNull();
  });
});
