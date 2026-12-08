import { describe, expect, it } from "vitest";

import { alteracoesEfetivas, CampoDesconhecidoError, codificarBooleano, corpoVazio } from "../patch-booleano";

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

  it("codifica null sem usar texto vazio", () => {
    expect(codificarBooleano(true)).toBe("true");
    expect(codificarBooleano(false)).toBe("false");
    expect(codificarBooleano(null)).toBe("null");
  });
});
