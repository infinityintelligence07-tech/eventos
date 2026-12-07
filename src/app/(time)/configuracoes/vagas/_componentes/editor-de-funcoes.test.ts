import { describe, expect, it } from "vitest";

import { AVISO_AO_DESLIGAR_VARIAS, conjuntoMudou, descricaoDaConfirmacao, nomesDesligados, tituloDaConfirmacao } from "./editor-de-funcoes-logica";

const funcoes = [
  { codigo: "TUTOR", nome: "Tutor" },
  { codigo: "DJ", nome: "DJ" },
  { codigo: "STAFF", nome: "Staff" },
];

describe("confirmação ao desligar funções", () => {
  it("uma função leva o nome no título", () => {
    expect(tituloDaConfirmacao("ASM", ["Tutor"], false)).toBe("Desligar Tutor em ASM?");
  });

  it("várias funções levam a contagem, a lista de nomes e o aviso no plural", () => {
    const nomes = nomesDesligados(["TUTOR", "DJ", "STAFF"], new Set(["STAFF"]), funcoes);
    expect(tituloDaConfirmacao("ASM", nomes, false)).toBe("Desligar 2 funções em ASM?");
    expect(descricaoDaConfirmacao(nomes, "As vagas desta função deixam de ser geradas.", false)).toBe(`Tutor, DJ. ${AVISO_AO_DESLIGAR_VARIAS}`);
  });

  it("com todas desmarcadas, avisa no plural e não lista os nomes", () => {
    const nomes = Array.from({ length: 19 }, (_, indice) => `Função ${indice + 1}`);
    expect(tituloDaConfirmacao("ASM", nomes, true)).toBe("Nenhuma vaga será gerada para ASM");
    const descricao = descricaoDaConfirmacao(nomes, "As vagas desta função deixam de ser geradas.", true);
    expect(descricao).toBe(AVISO_AO_DESLIGAR_VARIAS);
    expect(descricao).not.toContain("Função 1");
  });

  it("marca pendente só quando o conjunto mudou", () => {
    const ativas = new Set(funcoes.map((funcao) => funcao.codigo));
    expect(conjuntoMudou(["TUTOR", "DJ"], new Set(["TUTOR", "DJ"]), ativas)).toBe(false);
    expect(conjuntoMudou(["TUTOR", "DJ"], new Set(["DJ"]), ativas)).toBe(true);
  });
});
