import { describe, expect, it } from "vitest";

import { GRUPOS_DO_MENU, itemAtivoDoMenu, ROTAS_DO_MENU, rotasDoMenu } from "../menu";

describe("item ativo do menu", () => {
  it("acende pela rota e pelas subrotas", () => {
    expect(itemAtivoDoMenu("/calendario")).toBe("Calendário");
    expect(itemAtivoDoMenu("/escalas/aprovacao")).toBe("Escalas");
    expect(itemAtivoDoMenu("/configuracoes/vagas")).toBe("Configurações");
    expect(itemAtivoDoMenu("/disponibilidade/nova")).toBe("Disponibilidade");
  });

  it("Voos e Hospedagem são itens separados: cada um acende só nas suas telas", () => {
    expect(itemAtivoDoMenu("/logistica/voos")).toBe("Voos");
    expect(itemAtivoDoMenu("/logistica/hospedagem")).toBe("Hospedagem");
    // Caronas são montadas junto com os quartos: /logistica/caronas leva para a Hospedagem.
    expect(itemAtivoDoMenu("/logistica/caronas")).toBe("Hospedagem");
    expect(itemAtivoDoMenu("/logistica/creditos")).toBe("Hospedagem");
    // /logistica só redireciona para /logistica/voos.
    expect(itemAtivoDoMenu("/logistica")).toBeNull();
  });

  it("cada tela da logística pertence a um item do menu (nenhuma fica sem dono)", () => {
    const donos = ["voos", "caronas", "hospedagem", "creditos"].map((tela) => itemAtivoDoMenu(`/logistica/${tela}`));
    expect(donos).toEqual(["Voos", "Hospedagem", "Hospedagem", "Hospedagem"]);
    expect(ROTAS_DO_MENU.filter((rota) => rota.nome === "Voos" || rota.nome === "Hospedagem").map((rota) => rota.href)).toEqual(["/logistica/voos", "/logistica/hospedagem"]);
  });

  it("o menu vem em blocos: o Painel de controle e a Dashboard no topo e cada item num grupo conhecido", () => {
    const porGrupo = GRUPOS_DO_MENU.map((grupo) => [grupo, ROTAS_DO_MENU.filter((rota) => rota.grupo === grupo).map((rota) => rota.nome)]);
    expect(porGrupo).toEqual([
      [null, ["Painel de controle", "Dashboard"]],
      ["Operação", ["Calendário", "Escalas", "Disponibilidade"]],
      ["Comunicação e logística", ["Central de conversas", "Comunicação", "Voos", "Hospedagem"]],
      ["Gestão", ["Pessoas", "Custos", "Configurações", "Visão da agência"]],
    ]);
  });

  it("a Central de conversas fica acima de Comunicação, marcada como em breve, e acende na própria tela", () => {
    expect(ROTAS_DO_MENU.filter((rota) => rota.emBreve).map((rota) => rota.nome)).toEqual(["Central de conversas"]);
    expect(itemAtivoDoMenu("/central-de-conversas")).toBe("Central de conversas");
    expect(itemAtivoDoMenu("/comunicacao")).toBe("Comunicação");
  });

  it("a Visão da agência só entra no menu de quem está na lista, logo abaixo de Configurações", () => {
    const nomes = (ator: Parameters<typeof rotasDoMenu>[0]) => rotasDoMenu(ator).map((rota) => rota.nome);
    expect(nomes({ perfis: ["EVENTOS_LIDER"] })).not.toContain("Visão da agência");
    expect(nomes({ perfis: ["EVENTOS_LIDER"], veAAgencia: false })).not.toContain("Visão da agência");
    expect(nomes({ perfis: ["EVENTOS_TIME"], veAAgencia: true }).slice(-2)).toEqual(["Configurações", "Visão da agência"]);
    expect(itemAtivoDoMenu("/visao-da-agencia/hospedagem")).toBe("Visão da agência");
  });

  it("não confunde prefixo de palavra", () => {
    expect(itemAtivoDoMenu("/custosx")).toBeNull();
    expect(itemAtivoDoMenu("/")).toBeNull();
  });

  it("nas telas do evento acende a origem; o resumo acende Calendário", () => {
    const id = "/eventos/7e570000-0000-7000-8000-000000000001";
    expect(itemAtivoDoMenu(id)).toBe("Calendário");
    expect(itemAtivoDoMenu(`${id}/escala`)).toBe("Escalas");
    expect(itemAtivoDoMenu(`${id}/comunicacao`)).toBe("Comunicação");
    expect(itemAtivoDoMenu(`${id}/logistica`)).toBe("Voos");
    expect(itemAtivoDoMenu(`${id}/custos`)).toBe("Custos");
  });
});
