import { describe, expect, it } from "vitest";

import {
  alteracoesEfetivas,
  atualizarAntesNoFormData,
  CampoDesconhecidoError,
  codificarBooleano,
  corpoVazio,
  mensagemConflitoDoTime,
  MENSAGEM_CONFLITO_DO_TITULAR,
  textoNoCadastroAgora,
} from "../patch-booleano";

describe("patch dos booleanos", () => {
  it("calcula o diff e ignora antes igual a depois", () => {
    expect(
      alteracoesEfetivas({
        possuiCamiseta: { antes: false, depois: true },
        fezConfronto: { antes: true, depois: true },
        temCnpj: { antes: null, depois: false },
      }),
    ).toEqual([
      { campo: "possuiCamiseta", antes: false, depois: true },
      { campo: "temCnpj", antes: null, depois: false },
    ]);
    expect(alteracoesEfetivas({ possuiCamiseta: { antes: null, depois: null } })).toEqual([]);
    expect(alteracoesEfetivas({})).toEqual([]);
  });

  it("recusa campo desconhecido e reconhece corpo vazio", () => {
    expect(() => alteracoesEfetivas({ email: { antes: null, depois: true } } as never)).toThrow(CampoDesconhecidoError);
    expect(corpoVazio({})).toBe(true);
    expect(corpoVazio({ possuiCamiseta: { antes: false, depois: true } })).toBe(false);
  });

  it("separa o texto do titular e o do time, com fallback de nome", () => {
    expect(MENSAGEM_CONFLITO_DO_TITULAR).toBe(
      "Outra pessoa alterou o seu cadastro enquanto você editava, então nada foi salvo. Confira os dados atuais e salve de novo. O que você escolheu continua na tela.",
    );
    expect(mensagemConflitoDoTime("Marina")).toBe(
      "Outra pessoa alterou o cadastro de Marina enquanto você editava, então nada foi salvo. Confira os dados atuais e salve de novo. O que você escolheu continua na tela.",
    );
    expect(mensagemConflitoDoTime("  ")).toContain("o cadastro desta pessoa");
    expect(mensagemConflitoDoTime(null)).toContain("o cadastro desta pessoa");
    expect(textoNoCadastroAgora(true)).toBe("No cadastro agora: Sim");
    expect(textoNoCadastroAgora(false)).toBe("No cadastro agora: Não");
  });

  it("no conflito, troca o antes e deixa o rascunho", () => {
    const form = new FormData();
    form.set("possuiCamiseta[antes]", "null");
    form.set("possuiCamiseta[depois]", "true");
    expect(
      atualizarAntesNoFormData(form, { possuiCamiseta: false, fezConfronto: null, temCnpj: null }),
    ).toEqual(["possuiCamiseta"]);
    expect(form.get("possuiCamiseta[antes]")).toBe("false");
    expect(form.get("possuiCamiseta[depois]")).toBe("true");
  });

  it("codifica null sem usar texto vazio", () => {
    expect(codificarBooleano(true)).toBe("true");
    expect(codificarBooleano(false)).toBe("false");
    expect(codificarBooleano(null)).toBe("null");
  });
});
