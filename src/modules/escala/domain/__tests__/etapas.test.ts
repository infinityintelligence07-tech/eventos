import { describe, expect, it } from "vitest";

import { type EntradaDasEtapas, etapaAberta, etapasDoEvento, type FrenteDaEscala } from "../etapas";

const frente = (extra: Partial<FrenteDaEscala> = {}): FrenteDaEscala => ({
  status: "EM_MONTAGEM",
  pessoas: 0,
  liberacao: "2027-01-03",
  liberada: true,
  pendencia: null,
  enviadaNoDia: null,
  aprovadaNoDia: null,
  ...extra,
});

/** Evento do polo de casa, com as vagas confirmadas e nada mais feito. */
const deCasa = (extra: Partial<EntradaDasEtapas> = {}): EntradaDasEtapas => ({
  vagas: { total: 23, faltam: [] },
  aviao: null,
  local: { ...frente(), vagasAbertas: 23, semDeslocamento: 0 },
  voos: { deAviao: 0, emitidos: 0 },
  comunicada: false,
  hotel: { precisam: 0, comReserva: 0, naoSeAplica: true },
  ...extra,
});

const resumo = (entrada: EntradaDasEtapas) => etapasDoEvento(entrada).etapas.map((etapa) => `${etapa.numero} ${etapa.nome}: ${etapa.estado} · ${etapa.legenda}`);
const local = (extra: Partial<EntradaDasEtapas["local"]>) => ({ ...frente(), vagasAbertas: 0, semDeslocamento: 0, ...extra });
const aviao = (extra: Partial<NonNullable<EntradaDasEtapas["aviao"]>>) => ({ ...frente({ liberacao: "2026-11-28" }), semDadosDeVoo: 0, ...extra });

describe("trilha em etapas do evento", () => {
  it("polo de casa: cinco etapas em fila, e cada uma só abre com a anterior concluída", () => {
    expect(resumo(deCasa({ vagas: { total: 23, faltam: ["Confirme o número de vagas de: Staff."] } }))).toEqual([
      "1 Vagas: ABERTA · Falta confirmar",
      "2 Escala: TRAVADA · Abre depois de Vagas",
      "3 Aprovação: TRAVADA · Abre depois de Escala",
      "4 Comunicação: TRAVADA · Abre depois de Aprovação",
      "5 Logística: TRAVADA · Abre depois de Comunicação",
    ]);
    expect(resumo(deCasa({ local: local({ pessoas: 6 }) }))).toEqual([
      "1 Vagas: FEITA · Concluída",
      "2 Escala: ABERTA · Em andamento",
      "3 Aprovação: TRAVADA · Abre depois de Escala",
      "4 Comunicação: TRAVADA · Abre depois de Aprovação",
      "5 Logística: TRAVADA · Abre depois de Comunicação",
    ]);
    expect(resumo(deCasa({ local: local({ pessoas: 23, status: "AGUARDANDO_APROVACAO", enviadaNoDia: "2027-01-05" }) })).slice(1, 3)).toEqual([
      "2 Escala: FEITA · Concluída em 05/01",
      "3 Aprovação: ABERTA · Com a líder",
    ]);
    const aprovada = deCasa({ local: local({ pessoas: 23, status: "APROVADA", enviadaNoDia: "2027-01-05", aprovadaNoDia: "2027-01-06" }) });
    expect(resumo(aprovada).slice(2)).toEqual(["3 Aprovação: FEITA · Aprovada em 06/01", "4 Comunicação: ABERTA · Copys a enviar", "5 Logística: TRAVADA · Abre depois de Comunicação"]);
    // Com as copys enviadas, a Logística abre; sem ninguém precisando de hotel, ela ganha o check sozinha.
    const tudo = etapasDoEvento({ ...aprovada, comunicada: true });
    expect(tudo).toMatchObject({ concluido: true, feitas: 5, atual: null, emParalelo: [], comAviao: false });
    const comHotel = etapasDoEvento({ ...aprovada, comunicada: true, hotel: { precisam: 3, comReserva: 1, naoSeAplica: false } });
    expect(comHotel).toMatchObject({ concluido: false, atual: "LOGISTICA" });
    expect(comHotel.etapas.at(-1)).toMatchObject({ estado: "ABERTA", legenda: "Hotel: 1 de 3", destaque: "ATENCAO" });
  });

  it("a etapa atual do evento sem nada montado é a Escala, e a frente que não liberou mostra a data", () => {
    const antes = etapasDoEvento(deCasa({ local: local({ liberada: false, liberacao: "2027-01-27" }) }));
    expect(antes.atual).toBe("ESCALA");
    expect(antes.etapas[1]).toMatchObject({ estado: "ABERTA", legenda: "Libera em 27/01", liberaEm: "2027-01-27" });
    expect(etapasDoEvento(deCasa()).etapas[1]).toMatchObject({ legenda: "A montar", liberaEm: null });
  });

  it("não aprovada: a Escala volta a ficar aberta, com destaque, e a Aprovação trava de novo", () => {
    const etapas = etapasDoEvento(deCasa({ local: local({ pessoas: 20, status: "DEVOLVIDA" }) }));
    expect(etapas.etapas[1]).toMatchObject({ estado: "ABERTA", legenda: "Não aprovada: ajustar", destaque: "ATENCAO" });
    expect(etapas.etapas[2]).toMatchObject({ estado: "TRAVADA" });
    expect(etapas.atual).toBe("ESCALA");
  });

  it("com gente de avião: oito etapas numa linha só; a Escala de avião vem depois da Aprovação, mas abre com as Vagas", () => {
    const etapas = etapasDoEvento(deCasa({ aviao: aviao({ pessoas: 4, semDadosDeVoo: 1 }), voos: { deAviao: 4, emitidos: 0 } }));
    expect(etapas.comAviao).toBe(true);
    expect(etapas.etapas.map((etapa) => `${etapa.numero} ${etapa.nome}: ${etapa.estado}`)).toEqual([
      "1 Vagas: FEITA",
      "2 Escala: ABERTA",
      "3 Aprovação: TRAVADA",
      "4 Escala de avião: ABERTA",
      "5 Aprovação do avião: TRAVADA",
      "6 Voos: TRAVADA",
      "7 Comunicação: TRAVADA",
      "8 Logística: TRAVADA",
    ]);
    // A Escala de avião não espera a Escala nem a Aprovação: só as Vagas.
    expect(etapas.etapas[3]).toMatchObject({ chave: "ESCALA_AVIAO", depoisDe: ["VAGAS"] });
    expect(etapas.etapas[3]!.itens).toEqual([
      { ok: true, texto: "Quem vai de avião está na escala", detalhe: "4 pessoas de avião." },
      { ok: false, texto: "Voo de todos preenchido", detalhe: "Falta o voo de 1 pessoa." },
    ]);
    expect(etapas.etapas[6]).toMatchObject({ legenda: "Abre com as duas aprovações", depoisDe: ["APROVACAO_AVIAO", "APROVACAO"] });
  });

  it("um voo travado na agência não segura a Escala nem a Comunicação", () => {
    const entrada = deCasa({
      aviao: aviao({ pessoas: 4, status: "APROVADA", enviadaNoDia: "2026-12-01", aprovadaNoDia: "2026-12-05" }),
      voos: { deAviao: 4, emitidos: 3 },
      local: local({ pessoas: 17, vagasAbertas: 2, pendencia: { etapa: "ENVIO", responsavel: "OPERACIONAL", prazo: "2027-01-30", dias: 1, situacao: "ATENCAO" } }),
    });
    const etapas = etapasDoEvento(entrada);
    expect(resumo(entrada).slice(1, 6)).toEqual([
      "2 Escala: ABERTA · Em andamento",
      "3 Aprovação: TRAVADA · Abre depois de Escala",
      "4 Escala de avião: FEITA · Concluída em 01/12",
      "5 Aprovação do avião: FEITA · Aprovada em 05/12",
      "6 Voos: ABERTA · 3 de 4 emitidos",
    ]);
    // A etapa do time é a atual; a que depende da agência aparece como "também aberta".
    expect(etapas).toMatchObject({ atual: "ESCALA", emParalelo: ["VOOS"], concluido: false });
    expect(etapas.etapas[1]!.prazo).toEqual({ prazo: "2027-01-30", dias: 1, situacao: "ATENCAO" });
    // Vaga aberta não impede concluir a Escala: o item aparece, mas com ok.
    expect(etapas.etapas[1]!.itens.every((item) => item.ok)).toBe(true);
    // A Escala mostra todo mundo: a conferência conta quem vai de avião junto.
    expect(etapas.etapas[1]!.itens[0]!.detalhe).toBe("21 pessoas, 4 de avião.");
    expect(etapas.etapas[1]!.itens[1]!.detalhe).toBe("2 vagas abertas: não impede o envio, a líder vê o aviso.");

    // A Comunicação só abre com as duas aprovações; os voos ainda abertos não seguram.
    const aprovadas = etapasDoEvento({ ...entrada, local: local({ pessoas: 19, status: "APROVADA" }) });
    expect(aprovadas.etapas.find((etapa) => etapa.chave === "COMUNICACAO")).toMatchObject({ estado: "ABERTA" });
    expect(aprovadas).toMatchObject({ atual: "COMUNICACAO", emParalelo: ["VOOS"] });
    // Mas o evento só fica concluído com os voos emitidos também.
    const quase = etapasDoEvento({ ...entrada, local: local({ pessoas: 19, status: "APROVADA" }), comunicada: true });
    expect(quase).toMatchObject({ concluido: false, atual: "VOOS", feitas: 7 });
    expect(etapasDoEvento({ ...entrada, voos: { deAviao: 4, emitidos: 4 }, local: local({ pessoas: 19, status: "APROVADA" }), comunicada: true })).toMatchObject({ concluido: true, feitas: 8 });
  });

  it("com a Escala e a Escala de avião abertas, a atual é a que já liberou; se as duas liberaram, a do prazo mais apertado", () => {
    const base = deCasa({ aviao: aviao({ pessoas: 2 }), voos: { deAviao: 2, emitidos: 0 } });
    expect(etapasDoEvento({ ...base, local: local({ liberada: false, liberacao: "2027-02-28" }) })).toMatchObject({ atual: "ESCALA_AVIAO", emParalelo: ["ESCALA"] });
    const prazo = (dias: number) => ({ etapa: "ENVIO" as const, responsavel: "OPERACIONAL" as const, prazo: "2027-01-10", dias, situacao: "NO_PRAZO" as const });
    expect(etapasDoEvento({ ...base, aviao: aviao({ pessoas: 2, pendencia: prazo(9) }), local: local({ pessoas: 3, pendencia: prazo(2) }) }).atual).toBe("ESCALA");
    expect(etapasDoEvento({ ...base, aviao: aviao({ pessoas: 2, pendencia: prazo(1) }), local: local({ pessoas: 3, pendencia: prazo(2) }) }).atual).toBe("ESCALA_AVIAO");
  });

  it("só gente de avião na escala: a conferência da Escala diz que falta quem não vai de avião", () => {
    const etapas = etapasDoEvento(deCasa({ aviao: aviao({ pessoas: 2 }), voos: { deAviao: 2, emitidos: 0 }, local: local({ pessoas: 0 }) }));
    expect(etapas.etapas[1]!.itens[0]).toEqual({ ok: false, texto: "Tem gente na escala", detalhe: "Só quem vai de avião até agora (2). Adicione quem não vai de avião para enviar." });
  });

  it("o que já tem o check não some se as vagas voltarem a ficar abertas; só o que falta fazer trava", () => {
    const entrada = deCasa({
      vagas: { total: 23, faltam: ["Confirme o número de vagas de: DJ."] },
      aviao: aviao({ pessoas: 4, status: "APROVADA" }),
      voos: { deAviao: 4, emitidos: 1 },
      local: local({ pessoas: 5 }),
    });
    const etapas = etapasDoEvento(entrada);
    expect(resumo(entrada).slice(0, 5)).toEqual([
      "1 Vagas: ABERTA · Falta confirmar",
      "2 Escala: TRAVADA · Abre depois de Vagas",
      "3 Aprovação: TRAVADA · Abre depois de Escala",
      "4 Escala de avião: FEITA · Concluída",
      "5 Aprovação do avião: FEITA · Aprovada",
    ]);
    expect(resumo(entrada)[5]).toBe("6 Voos: ABERTA · 1 de 4 emitidos");
    expect(etapas.atual).toBe("VAGAS");
    expect(etapaAberta(etapas, "ESCALA")).toBe(false);
    expect(etapaAberta(etapas, "ESCALA_AVIAO")).toBe(true);
    expect(etapaAberta(etapas, "VOOS")).toBe(true);
    expect(etapas.etapas[0]!.itens).toEqual([{ ok: false, texto: "Número de vagas confirmado", detalhe: "Confirme o número de vagas de: DJ." }]);
  });
});
