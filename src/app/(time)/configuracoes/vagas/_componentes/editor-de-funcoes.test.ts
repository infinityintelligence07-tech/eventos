import { describe, expect, it } from "vitest";

import { conjuntoMudou, descricaoDaConfirmacao, nomesDesligados, tituloDaConfirmacao } from "./editor-de-funcoes-logica";

const funcoes = [
  { codigo: "TUTOR", nome: "Tutor" },
  { codigo: "DJ", nome: "DJ" },
  { codigo: "STAFF", nome: "Staff" },
];

describe("confirmação ao desligar funções", () => {
  it("uma função leva o nome no título", () => {
    expect(tituloDaConfirmacao("ASM", ["Tutor"], false)).toBe("Desligar Tutor em ASM?");
  });

  it("várias funções levam a contagem, e a descrição lista os nomes", () => {
    const nomes = nomesDesligados(["TUTOR", "DJ", "STAFF"], new Set(["STAFF"]), funcoes);
    expect(tituloDaConfirmacao("ASM", nomes, false)).toBe("Desligar 2 funções em ASM?");
    expect(descricaoDaConfirmacao(nomes, "A vaga confirmada permanece.")).toBe("Tutor, DJ. A vaga confirmada permanece.");
  });

  it("com todas desmarcadas, avisa que nenhuma vaga será gerada", () => {
    expect(tituloDaConfirmacao("ASM", ["Tutor", "DJ"], true)).toBe("Nenhuma vaga será gerada para ASM");
  });

  it("marca pendente só quando o conjunto mudou", () => {
    const ativas = new Set(funcoes.map((funcao) => funcao.codigo));
    expect(conjuntoMudou(["TUTOR", "DJ"], new Set(["TUTOR", "DJ"]), ativas)).toBe(false);
    expect(conjuntoMudou(["TUTOR", "DJ"], new Set(["DJ"]), ativas)).toBe(true);
  });
});
