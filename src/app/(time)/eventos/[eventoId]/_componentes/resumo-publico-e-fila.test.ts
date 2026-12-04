import { describe, expect, it } from "vitest";

import { AJUDA_DO_PUBLICO, AJUDA_DO_PUBLICO_MANUAL, ajudaDaExpectativa } from "./ajuda-do-publico";

describe("ajuda da expectativa de público", () => {
  it("MANUAL diz que o número deixa de atualizar sozinho", () => {
    expect(ajudaDaExpectativa("MANUAL")).toBe(AJUDA_DO_PUBLICO_MANUAL);
    expect(AJUDA_DO_PUBLICO_MANUAL).toBe(
      "A sincronização preenche com o maior entre a meta e os inscritos ativos. Se você corrigir, o número fica o que você informou e deixa de atualizar sozinho. Muda a sugestão de líderes.",
    );
  });

  it("META e INSCRITOS mantêm a ajuda de hoje", () => {
    expect(ajudaDaExpectativa("META")).toBe(AJUDA_DO_PUBLICO);
    expect(ajudaDaExpectativa("INSCRITOS")).toBe(AJUDA_DO_PUBLICO);
    expect(AJUDA_DO_PUBLICO).toBe(
      "Vem do IAM Control (o maior entre a meta e os inscritos ativos). Corrija se souber de um número melhor. Muda a sugestão de líderes.",
    );
  });
});
