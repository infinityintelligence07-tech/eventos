import { describe, expect, it } from "vitest";

import {
  CHAVE_DIAS_DE_ATENCAO,
  CHAVES_DE_PRAZO,
  CHAVES_DOS_MARCOS,
  conclusaoDaEtapa,
  diaDoPrazo,
  etapaPendente,
  marcosDaTrilha,
  PRAZOS_PADRAO,
  prazosConfigurados,
  situacaoDaTrilha,
  situacaoDePrazo,
  statusDaTrilhaNoEvento,
  trilhaAplicavel,
  trilhaDoDeslocamento,
} from "../trilha";

const config = (valores: Record<string, string | null>) => new Map(Object.entries(valores));

describe("marcos da trilha", () => {
  it("calendário de exemplo: evento em 10/04/2027, dias corridos", () => {
    expect(marcosDaTrilha("COM_VOO", "2027-04-10")).toEqual({ liberacao: "2026-12-31", envio: "2027-01-05", aprovacao: "2027-01-10" });
    expect(marcosDaTrilha("SEM_VOO", "2027-04-10")).toEqual({ liberacao: "2027-03-01", envio: "2027-03-04", aprovacao: "2027-03-06" });
  });

  it("atravessa ano bissexto e usa os dias configurados", () => {
    expect(marcosDaTrilha("SEM_VOO", "2028-03-10").liberacao).toBe("2028-01-30");
    const prazos = { ...PRAZOS_PADRAO, marcos: { ...PRAZOS_PADRAO.marcos, SEM_VOO: { liberacao: 30, envio: 20, aprovacao: 10 } } };
    expect(marcosDaTrilha("SEM_VOO", "2027-04-10", prazos)).toEqual({ liberacao: "2027-03-11", envio: "2027-03-21", aprovacao: "2027-03-31" });
  });

  it("o prazo vence no dia de São Paulo, não no de UTC", () => {
    expect(diaDoPrazo(new Date("2027-01-06T02:30:00Z"))).toBe("2027-01-05");
    expect(diaDoPrazo(new Date("2027-01-06T03:00:00Z"))).toBe("2027-01-06");
  });
});

describe("prazos configurados", () => {
  it("sem configuração vale o padrão: 100/95/90, 40/37/35 e atenção com dois dias", () => {
    expect(prazosConfigurados(new Map())).toEqual(PRAZOS_PADRAO);
    expect(PRAZOS_PADRAO).toEqual({
      marcos: { COM_VOO: { liberacao: 100, envio: 95, aprovacao: 90 }, SEM_VOO: { liberacao: 40, envio: 37, aprovacao: 35 } },
      diasDeAtencao: 2,
    });
  });

  it("lê os dias de cada trilha e o limite de atenção", () => {
    const prazos = prazosConfigurados(
      config({
        [CHAVES_DOS_MARCOS.COM_VOO.liberacao]: "120",
        [CHAVES_DOS_MARCOS.COM_VOO.envio]: "110",
        [CHAVES_DOS_MARCOS.COM_VOO.aprovacao]: " 100 ",
        [CHAVE_DIAS_DE_ATENCAO]: "5",
      }),
    );
    expect(prazos.marcos.COM_VOO).toEqual({ liberacao: 120, envio: 110, aprovacao: 100 });
    expect(prazos.marcos.SEM_VOO).toEqual(PRAZOS_PADRAO.marcos.SEM_VOO);
    expect(prazos.diasDeAtencao).toBe(5);
  });

  it("trilha com marco faltando, inválido ou fora de ordem fica inteira no padrão", () => {
    const chaves = CHAVES_DOS_MARCOS.SEM_VOO;
    const com = (valores: Record<string, string | null>) => prazosConfigurados(config(valores)).marcos.SEM_VOO;
    expect(com({ [chaves.liberacao]: "50" })).toEqual(PRAZOS_PADRAO.marcos.SEM_VOO);
    expect(com({ [chaves.liberacao]: "50", [chaves.envio]: "abc", [chaves.aprovacao]: "30" })).toEqual(PRAZOS_PADRAO.marcos.SEM_VOO);
    expect(com({ [chaves.liberacao]: "30", [chaves.envio]: "35", [chaves.aprovacao]: "20" })).toEqual(PRAZOS_PADRAO.marcos.SEM_VOO);
    expect(com({ [chaves.liberacao]: "40", [chaves.envio]: "35", [chaves.aprovacao]: "35" })).toEqual(PRAZOS_PADRAO.marcos.SEM_VOO);
    expect(com({ [chaves.liberacao]: "999", [chaves.envio]: "35", [chaves.aprovacao]: "30" })).toEqual(PRAZOS_PADRAO.marcos.SEM_VOO);
    expect(prazosConfigurados(config({ [CHAVE_DIAS_DE_ATENCAO]: "45" })).diasDeAtencao).toBe(2);
  });

  it("as chaves cabem no CHECK de eventos.configuracao", () => {
    expect(CHAVES_DE_PRAZO).toHaveLength(7);
    for (const chave of CHAVES_DE_PRAZO) expect(chave).toMatch(/^[a-z][a-z0-9_]{1,59}$/);
  });
});

describe("trilha da pessoa e trilhas do evento", () => {
  it("avião vai para a escala de avião; sem deslocamento informado fica sem classificação", () => {
    expect(trilhaDoDeslocamento("VOO")).toBe("COM_VOO");
    expect(trilhaDoDeslocamento("CARONA")).toBe("SEM_VOO");
    expect(trilhaDoDeslocamento("CARRO_PROPRIO")).toBe("SEM_VOO");
    expect(trilhaDoDeslocamento(null)).toBeNull();
  });

  it("a escala de avião não existe em evento sem voo nem no polo de casa, a não ser que alguém vá de avião", () => {
    const evento = { semVoo: false, deCasa: false, pessoasDeAviao: 0 };
    expect(trilhaAplicavel("COM_VOO", evento)).toBe(true);
    expect(trilhaAplicavel("COM_VOO", { ...evento, semVoo: true })).toBe(false);
    expect(trilhaAplicavel("COM_VOO", { ...evento, deCasa: true })).toBe(false);
    expect(trilhaAplicavel("COM_VOO", { semVoo: true, deCasa: true, pessoasDeAviao: 1 })).toBe(true);
    expect(trilhaAplicavel("SEM_VOO", { semVoo: true, deCasa: true, pessoasDeAviao: 0 })).toBe(true);
  });

  it("status do evento vira status da trilha; comunicada continua aprovada", () => {
    expect(statusDaTrilhaNoEvento("SEM_ESCALA")).toBe("EM_MONTAGEM");
    expect(statusDaTrilhaNoEvento("RASCUNHO")).toBe("EM_MONTAGEM");
    expect(statusDaTrilhaNoEvento("AGUARDANDO_APROVACAO")).toBe("AGUARDANDO_APROVACAO");
    expect(statusDaTrilhaNoEvento("DEVOLVIDA")).toBe("DEVOLVIDA");
    expect(statusDaTrilhaNoEvento("APROVADA")).toBe("APROVADA");
    expect(statusDaTrilhaNoEvento("COMUNICADA")).toBe("APROVADA");
  });
});

describe("situação de prazo", () => {
  it("mais de dois dias: no prazo; de dois a zero: atenção; passou: atrasado", () => {
    expect(situacaoDePrazo("2027-01-05", "2027-01-02")).toEqual({ situacao: "NO_PRAZO", dias: 3 });
    expect(situacaoDePrazo("2027-01-05", "2027-01-03")).toEqual({ situacao: "ATENCAO", dias: 2 });
    expect(situacaoDePrazo("2027-01-05", "2027-01-05")).toEqual({ situacao: "ATENCAO", dias: 0 });
    expect(situacaoDePrazo("2027-01-05", "2027-01-06")).toEqual({ situacao: "ATRASADO", dias: -1 });
    expect(situacaoDePrazo("2027-01-05", "2027-01-01", 5)).toEqual({ situacao: "ATENCAO", dias: 4 });
  });

  it("etapa concluída guarda se foi no prazo e os dias de atraso", () => {
    expect(conclusaoDaEtapa("2027-01-05", "2027-01-03")).toEqual({ noPrazo: true, diasDeAtraso: 0 });
    expect(conclusaoDaEtapa("2027-01-05", "2027-01-05")).toEqual({ noPrazo: true, diasDeAtraso: 0 });
    expect(conclusaoDaEtapa("2027-01-05", "2027-01-08")).toEqual({ noPrazo: false, diasDeAtraso: 3 });
  });

  it("quem monta envia, a líder aprova, e aprovada não tem etapa", () => {
    expect(etapaPendente("EM_MONTAGEM")).toBe("ENVIO");
    expect(etapaPendente("DEVOLVIDA")).toBe("ENVIO");
    expect(etapaPendente("AGUARDANDO_APROVACAO")).toBe("APROVACAO");
    expect(etapaPendente("APROVADA")).toBeNull();
  });
});

describe("situação da trilha no dia (evento em 10/04/2027)", () => {
  const base = { tipo: "COM_VOO", status: "EM_MONTAGEM", aplicavel: true, pessoas: 0, dataInicio: "2027-04-10" } as const;
  const em = (hoje: string, mudancas: Partial<Parameters<typeof situacaoDaTrilha>[0]> = {}) => situacaoDaTrilha({ ...base, hoje, ...mudancas });

  it("evento misto antes de D-100: as duas trilhas aguardam liberação, sem pendência", () => {
    expect(em("2026-12-30")).toMatchObject({ estado: "AGUARDANDO_LIBERACAO", pendencia: null });
    expect(em("2026-12-30", { tipo: "SEM_VOO" })).toMatchObject({ estado: "AGUARDANDO_LIBERACAO", pendencia: null });
  });

  it("em D-100 só a escala de avião é liberada; em D-40 a sem voo também", () => {
    expect(em("2026-12-31")).toMatchObject({
      estado: "PENDENTE_DE_CRIACAO",
      pendencia: { etapa: "ENVIO", responsavel: "OPERACIONAL", prazo: "2027-01-05", dias: 5, situacao: "NO_PRAZO" },
    });
    expect(em("2026-12-31", { tipo: "SEM_VOO" }).estado).toBe("AGUARDANDO_LIBERACAO");
    expect(em("2027-03-01", { tipo: "SEM_VOO" })).toMatchObject({ estado: "PENDENTE_DE_CRIACAO", pendencia: { prazo: "2027-03-04", dias: 3, situacao: "NO_PRAZO" } });
  });

  it("com gente na trilha está em preenchimento; o prazo de quem monta continua o mesmo", () => {
    expect(em("2027-01-04", { pessoas: 4 })).toMatchObject({ estado: "EM_PREENCHIMENTO", pessoas: 4, pendencia: { etapa: "ENVIO", dias: 1, situacao: "ATENCAO" } });
  });

  it("enviada: a etapa passa a ser da líder, com o prazo de aprovação", () => {
    expect(em("2027-01-06", { status: "AGUARDANDO_APROVACAO", pessoas: 4 })).toMatchObject({
      estado: "AGUARDANDO_APROVACAO",
      pendencia: { etapa: "APROVACAO", responsavel: "TATICO", prazo: "2027-01-10", dias: 4, situacao: "NO_PRAZO" },
    });
  });

  it("aguardando aprovação e atrasada ao mesmo tempo: o estado não é trocado pelo atraso", () => {
    expect(em("2027-01-12", { status: "AGUARDANDO_APROVACAO" })).toMatchObject({ estado: "AGUARDANDO_APROVACAO", pendencia: { situacao: "ATRASADO", dias: -2 } });
  });

  it("devolvida: volta para quem monta com o prazo original, sem reiniciar", () => {
    expect(em("2027-03-05", { tipo: "SEM_VOO", status: "DEVOLVIDA", pessoas: 6 })).toMatchObject({
      estado: "DEVOLVIDA",
      pendencia: { etapa: "ENVIO", responsavel: "OPERACIONAL", prazo: "2027-03-04", dias: -1, situacao: "ATRASADO" },
    });
  });

  it("aprovada não tem pendência, mesmo depois do prazo", () => {
    expect(em("2027-02-01", { status: "APROVADA", pessoas: 4 })).toMatchObject({ estado: "APROVADA", pendencia: null });
  });

  it("evento cadastrado depois do prazo: já nasce liberado e atrasado pelos dias reais", () => {
    expect(em("2027-03-20")).toMatchObject({ estado: "PENDENTE_DE_CRIACAO", pendencia: { etapa: "ENVIO", prazo: "2027-01-05", dias: -74, situacao: "ATRASADO" } });
  });

  it("enviada antes da liberação: aparece como está, com o prazo da líder", () => {
    expect(em("2026-12-01", { status: "AGUARDANDO_APROVACAO" })).toMatchObject({ estado: "AGUARDANDO_APROVACAO", pendencia: { etapa: "APROVACAO", situacao: "NO_PRAZO" } });
  });

  it("trilha que não se aplica e evento encerrado não geram pendência", () => {
    expect(em("2027-02-01", { aplicavel: false })).toMatchObject({ estado: "NAO_SE_APLICA", pendencia: null });
    expect(em("2027-02-01", { encerrado: true })).toMatchObject({ estado: "PENDENTE_DE_CRIACAO", pendencia: null });
  });

  it("devolve os marcos da trilha", () => {
    expect(em("2027-01-01").marcos).toEqual({ liberacao: "2026-12-31", envio: "2027-01-05", aprovacao: "2027-01-10" });
  });
});
