import { describe, expect, it } from "vitest";

import type { UsuarioIdDaSessao } from "../usuario-da-sessao";

describe("UsuarioIdDaSessao", () => {
  it("não aceita uma string qualquer", () => {
    // @ts-expect-error string solta não é o id que staffDaIdentidade devolve
    const id: UsuarioIdDaSessao = "0193a3f0-0000-7000-8000-000000000099";
    expect(typeof id).toBe("string");
  });
});
