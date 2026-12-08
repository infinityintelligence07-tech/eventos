import { describe, expect, it } from "vitest";

import { RegraDeNegocioError } from "@/fluxos/_base";
import { ListaDeFuncoesRecusadaError, MENSAGEM_LISTA_RECUSADA } from "@/modules/escala";

import { MENSAGEM_DE_DEADLOCK, traduzirErro } from "../comum";

describe("traduzirErro", () => {
  it("40P01 vira mensagem em português, sem o código do Postgres", () => {
    const deadlock = Object.assign(new Error("deadlock detected"), { code: "40P01" });
    expect(() => traduzirErro({ cause: deadlock })).toThrow(RegraDeNegocioError);
    expect(() => traduzirErro({ cause: deadlock })).toThrow(MENSAGEM_DE_DEADLOCK);
  });

  it("o CHECK da lista vira a mensagem da tela, e outro 23514 segue cru", () => {
    const lista = { code: "23514", constraint: "tipo_evento_funcoes_habilitadas_check", message: "update funcoes_habilitadas" };
    expect(() => traduzirErro(lista)).toThrow(MENSAGEM_LISTA_RECUSADA);
    const outro = { code: "23514", constraint: "evento_vagas_treinador_check", message: "vagas_treinador" };
    expect(() => traduzirErro(outro)).toThrow(outro);
    expect(() => traduzirErro(new ListaDeFuncoesRecusadaError())).toThrow(MENSAGEM_LISTA_RECUSADA);
  });
});
