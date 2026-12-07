import { describe, expect, it } from "vitest";

import { listarEmPortugues } from "@/modules/comunicacao";
import { juntarFuncoes } from "@/modules/escala";

describe("texto da função na copy", () => {
  it("usa listarEmPortugues, com vírgula e 'e', na ordem de produto", () => {
    expect(
      juntarFuncoes(
        [
          { codigo: "FOTOGRAFO", nome: "Fotógrafo" },
          { codigo: "SOCIAL_MEDIA", nome: "Social media" },
          { codigo: "STAFF", nome: "Staff" },
        ],
        listarEmPortugues,
      ),
    ).toBe("Social media, Fotógrafo e Staff");
    expect(juntarFuncoes([{ codigo: "STAFF", nome: "Staff" }, { codigo: "DJ", nome: "DJ" }], listarEmPortugues)).toBe("DJ e Staff");
    expect(listarEmPortugues(["Social media", "Fotógrafo", "Staff"])).toBe("Social media, Fotógrafo e Staff");
  });
});
