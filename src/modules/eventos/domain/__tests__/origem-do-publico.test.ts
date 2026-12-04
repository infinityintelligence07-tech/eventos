import { describe, expect, it } from "vitest";

import { deveRegistrarMudancaDeOrigem, mensagemDeOrigemProibida, MENSAGEM_ORIGEM_PROIBIDA, ORIGEM_DA_EDICAO_HUMANA, origemGravadaPelaTela } from "../origem-do-publico";

describe("origem do público na edição humana", () => {
  it.each(["META", "INSCRITOS", "MANUAL", "outra"])("recusa %s vindo da tela", (valor) => {
    expect(mensagemDeOrigemProibida(valor)).toBe(MENSAGEM_ORIGEM_PROIBIDA);
  });

  it("MANUAL só quando o público muda; a fila sozinha deixa a origem que já estava", () => {
    expect(origemGravadaPelaTela(20, 21, "META")).toBe("MANUAL");
    expect(origemGravadaPelaTela(null, 10, null)).toBe("MANUAL");
    expect(origemGravadaPelaTela(20, 20, "META")).toBe("META");
    expect(origemGravadaPelaTela(20, 20, "INSCRITOS")).toBe("INSCRITOS");
    expect(origemGravadaPelaTela(null, null, null)).toBeNull();
  });

  it("formulário sem origem passa: o servidor é quem grava MANUAL", () => {
    expect(mensagemDeOrigemProibida(undefined)).toBeNull();
    expect(mensagemDeOrigemProibida(null)).toBeNull();
    expect(mensagemDeOrigemProibida("")).toBeNull();
    expect(ORIGEM_DA_EDICAO_HUMANA).toBe("MANUAL");
  });
});

describe("auditoria da sincronização", () => {
  it("só registra quando a origem muda", () => {
    expect(deveRegistrarMudancaDeOrigem("MANUAL", "MANUAL")).toBe(false);
    expect(deveRegistrarMudancaDeOrigem(null, null)).toBe(false);
    expect(deveRegistrarMudancaDeOrigem("META", "INSCRITOS")).toBe(true);
    expect(deveRegistrarMudancaDeOrigem(null, "META")).toBe(true);
  });
});
