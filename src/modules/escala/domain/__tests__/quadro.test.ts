import { describe, expect, it } from "vitest";

import {
  cumprimentoDosPrazos,
  type EtapaRegistrada,
  type EventoDoQuadro,
  eventoConcluido,
  gestaoDosEventos,
  liberamEmBreve,
  montarQuadro,
  numerosDoOperacional,
  numerosDoTatico,
  percentualNoPrazo,
  rotuloDoPrazo,
  trilhasDoOperacional,
  trilhasDoTatico,
  etapasDoEventoDoQuadro,
  dicaDasPessoasNaTrilha,
  textoDasPessoasNaTrilha,
} from "../quadro";
import type { StatusDaTrilha } from "../trilha";

// Hoje é 30/11/2026. Marcos padrão: com voo libera em D-100, envia até D-95 e aprova até D-90; sem voo, D-40, D-37 e D-35.
const HOJE = "2026-11-30";
const deCasa = (polo: string | null) => polo === "AM";

const trilha = (status: StatusDaTrilha = "EM_MONTAGEM", extra: Partial<EventoDoQuadro["trilhas"]["COM_VOO"]> = {}) => ({ status, enviadaEm: null, enviadaPor: null, devolucao: null, ...extra });

function evento(id: string, dataInicio: string, extra: Partial<Omit<EventoDoQuadro, "pessoas" | "trilhas">> & { pessoas?: Partial<EventoDoQuadro["pessoas"]>; trilhas?: Partial<EventoDoQuadro["trilhas"]> } = {}): EventoDoQuadro {
  const { pessoas, trilhas, ...resto } = extra;
  return {
    id,
    codigo: id,
    nome: id,
    dataInicio,
    dataFim: dataInicio,
    cidade: "Porto Alegre (RS)",
    poloCodigo: "POA",
    tipoSigla: "IPR",
    semVoo: false,
    semHospedagem: false,
    vagas: 20,
    vagasSemConfirmar: 0,
    comunicada: false,
    preenchidas: 0,
    voosFaltando: 0,
    voosEmitidos: 0,
    hotel: { precisam: 0, comReserva: 0 },
    pedidosAbertos: 0,
    ...resto,
    pessoas: { COM_VOO: 0, SEM_VOO: 0, semClassificacao: 0, ...pessoas },
    trilhas: { COM_VOO: trilha(), SEM_VOO: trilha(), ...trilhas },
  };
}

// O conjunto dos testes: um evento em cada situação.
const EVENTOS: EventoDoQuadro[] = [
  // Começa em 20/12: a sem voo devia ter sido enviada até 13/11 (atrasada há 17 dias); de casa, a com voo não se aplica.
  evento("DE_CASA", "2026-12-20", { poloCodigo: "AM", pessoas: { SEM_VOO: 8 }, preenchidas: 8 }),
  // Começa em 07/01: a sem voo vence em 01/12 (amanhã, atenção). A com voo, sem ninguém, devia ter sido criada até 04/10.
  evento("FORA", "2027-01-07", { pessoas: { SEM_VOO: 5, semClassificacao: 2 }, preenchidas: 7 }),
  // Começa em 05/03: com voo libera em 25/11 e vence em 30/11 (hoje); sem voo só libera em 24/01.
  evento("COM_GENTE", "2027-03-05", { pessoas: { COM_VOO: 3 }, voosFaltando: 1, preenchidas: 3 }),
  // Com a líder: a com voo foi enviada em 27/11 e a aprovação venceu em 28/11; a sem voo voltou para correção.
  evento("NA_LIDER", "2027-02-26", {
    pessoas: { COM_VOO: 2, SEM_VOO: 4 },
    trilhas: { COM_VOO: trilha("AGUARDANDO_APROVACAO", { enviadaEm: "2026-11-27", enviadaPor: "Time A" }), SEM_VOO: trilha("DEVOLVIDA", { devolucao: { em: "2026-11-29", motivo: "Faltam dois líderes." } }) },
  }),
  // Tudo aprovado, voos emitidos, escala comunicada e hotel reservado.
  evento("PRONTO", "2026-12-10", {
    comunicada: true,
    pessoas: { COM_VOO: 2, SEM_VOO: 6 },
    voosEmitidos: 2,
    hotel: { precisam: 2, comReserva: 2 },
    trilhas: { COM_VOO: trilha("APROVADA"), SEM_VOO: trilha("APROVADA") },
  }),
  // Longe: nada liberou ainda (com voo libera em 23/02/2027).
  evento("LONGE", "2027-06-03"),
];

const quadro = montarQuadro(EVENTOS, { hoje: HOJE, deCasa });
const chaves = (lista: { chave: string }[]) => lista.map((item) => item.chave);

describe("quadro das trilhas", () => {
  it("só entram as trilhas que se aplicam, cada uma com o estado e o prazo da etapa que falta", () => {
    expect(quadro.map((item) => [item.chave, item.estado, item.pendencia?.situacao ?? null, item.pendencia?.dias ?? null])).toEqual([
      ["DE_CASA:SEM_VOO", "EM_PREENCHIMENTO", "ATRASADO", -17],
      ["FORA:COM_VOO", "PENDENTE_DE_CRIACAO", "ATRASADO", -57],
      ["FORA:SEM_VOO", "EM_PREENCHIMENTO", "ATENCAO", 1],
      ["COM_GENTE:COM_VOO", "EM_PREENCHIMENTO", "ATENCAO", 0],
      ["COM_GENTE:SEM_VOO", "AGUARDANDO_LIBERACAO", null, null],
      ["NA_LIDER:COM_VOO", "AGUARDANDO_APROVACAO", "ATRASADO", -2],
      ["NA_LIDER:SEM_VOO", "DEVOLVIDA", "NO_PRAZO", 51],
      ["PRONTO:COM_VOO", "APROVADA", null, null],
      ["PRONTO:SEM_VOO", "APROVADA", null, null],
      ["LONGE:COM_VOO", "AGUARDANDO_LIBERACAO", null, null],
      ["LONGE:SEM_VOO", "AGUARDANDO_LIBERACAO", null, null],
    ]);
    // Quem ainda não tem deslocamento informado conta na sem voo.
    expect(quadro.find((item) => item.chave === "FORA:SEM_VOO")).toMatchObject({ pessoas: 7, semClassificacao: 2 });
    expect(quadro.find((item) => item.chave === "COM_GENTE:COM_VOO")).toMatchObject({ pessoas: 3, voosFaltando: 1 });
  });

  it("operacional: os estados não se sobrepõem, e o prazo é outro recorte das mesmas trilhas", () => {
    const numeros = numerosDoOperacional(quadro);
    expect(numeros).toEqual({ paraCriar: 1, emPreenchimento: 3, naoAprovadas: 1, aguardandoLiberacao: 3, noPrazo: 1, emAtencao: 2, atrasadas: 2, aEnviar: 5, proximaLiberacao: "2027-01-24" });
    expect(numeros.paraCriar + numeros.emPreenchimento + numeros.naoAprovadas).toBe(numeros.aEnviar);
    expect(numeros.noPrazo + numeros.emAtencao + numeros.atrasadas).toBe(numeros.aEnviar);
    // Sem recorte, todas as que falta enviar, a mais apertada primeiro.
    expect(chaves(trilhasDoOperacional(quadro, null))).toEqual(["FORA:COM_VOO", "DE_CASA:SEM_VOO", "COM_GENTE:COM_VOO", "FORA:SEM_VOO", "NA_LIDER:SEM_VOO"]);
    expect(chaves(trilhasDoOperacional(quadro, "atrasadas"))).toEqual(["FORA:COM_VOO", "DE_CASA:SEM_VOO"]);
    expect(chaves(trilhasDoOperacional(quadro, "nao-aprovadas"))).toEqual(["NA_LIDER:SEM_VOO"]);
    expect(chaves(liberamEmBreve(quadro, 2))).toEqual(["COM_GENTE:SEM_VOO", "LONGE:COM_VOO"]);
  });

  it("tático: o que espera a líder e, à parte, o que ainda não foi enviado com o prazo dela acabando", () => {
    expect(numerosDoTatico(quadro)).toEqual({ aguardando: 1, vencendo: 0, atrasadas: 1, emRisco: 1, maisAntiga: "2026-11-27" });
    expect(chaves(trilhasDoTatico(quadro, "aguardando"))).toEqual(["NA_LIDER:COM_VOO"]);
    // Em risco: o prazo da líder do DE_CASA venceu em 15/11. O do FORA sem voo vence em 03/12 (faltam 3 dias, ainda no
    // prazo) e só entra quando chegar à atenção.
    expect(trilhasDoTatico(quadro, "em-risco").map((item) => [item.chave, item.prazoDaLider!.situacao, item.prazoDaLider!.prazo])).toEqual([["DE_CASA:SEM_VOO", "ATRASADO", "2026-11-15"]]);
    const doisDiasDepois = montarQuadro(EVENTOS, { hoje: "2026-12-02", deCasa });
    expect(chaves(trilhasDoTatico(doisDiasDepois, "em-risco"))).toEqual(["DE_CASA:SEM_VOO", "FORA:SEM_VOO"]);
    // A trilha com voo vazia não chega à líder: é pendência de quem monta, não risco da aprovação.
    expect(quadro.find((item) => item.chave === "FORA:COM_VOO")!.prazoDaLider).toBeNull();
  });

  it("gestão: eventos distintos em cada indicador; concluído pede todas as etapas da trilha do evento", () => {
    const gestao = gestaoDosEventos(EVENTOS, quadro);
    expect(gestao.eventos).toBe(6);
    expect(gestao.porRecorte).toEqual({
      "escala-pendente": ["DE_CASA", "FORA", "COM_GENTE", "NA_LIDER"],
      "escala-atrasada": ["DE_CASA", "FORA", "NA_LIDER"],
      "logistica-pendente": [],
      concluidos: ["PRONTO"],
    });
    const pronto = EVENTOS.find((item) => item.id === "PRONTO")!;
    expect(eventoConcluido({ ...pronto, voosEmitidos: 1 })).toBe(false);
    // Aprovado e com a logística pronta, mas sem a Comunicação: ainda falta uma etapa.
    expect(eventoConcluido({ ...pronto, comunicada: false })).toBe(false);
    expect(eventoConcluido({ ...pronto, vagasSemConfirmar: 1 })).toBe(false);
    // É a mesma conta da trilha que aparece na lista e na tela do evento.
    for (const item of [pronto, { ...pronto, comunicada: false }, { ...pronto, vagasSemConfirmar: 1 }, { ...pronto, voosEmitidos: 1 }, ...EVENTOS]) {
      expect(etapasDoEventoDoQuadro(item, { hoje: HOJE, deCasa }).concluido).toBe(eventoConcluido(item));
    }
    expect(eventoConcluido({ ...pronto, hotel: { precisam: 2, comReserva: 1 } })).toBe(false);
    expect(eventoConcluido({ ...pronto, hotel: { precisam: 2, comReserva: 0 }, semHospedagem: true })).toBe(true);
    // Ninguém de avião: a trilha com voo em montagem não segura o evento.
    expect(eventoConcluido({ ...pronto, pessoas: { COM_VOO: 0, SEM_VOO: 6, semClassificacao: 0 }, voosEmitidos: 0, trilhas: { ...pronto.trilhas, COM_VOO: trilha() } })).toBe(true);
    expect(gestaoDosEventos([{ ...pronto, pedidosAbertos: 2 }], []).porRecorte["logistica-pendente"]).toEqual(["PRONTO"]);
  });

  it("o prazo em palavras: o dia do prazo ainda não é atraso", () => {
    expect([
      rotuloDoPrazo({ dias: -3, situacao: "ATRASADO" }),
      rotuloDoPrazo({ dias: -1, situacao: "ATRASADO" }),
      rotuloDoPrazo({ dias: 0, situacao: "ATENCAO" }),
      rotuloDoPrazo({ dias: 1, situacao: "ATENCAO" }),
      rotuloDoPrazo({ dias: 2, situacao: "ATENCAO" }),
      rotuloDoPrazo({ dias: 8, situacao: "NO_PRAZO" }),
    ]).toEqual(["Atrasada há 3 dias", "Atrasada há 1 dia", "Vence hoje", "Vence amanhã", "Vence em 2 dias", "Em 8 dias"]);
  });
});

describe("cumprimento dos prazos", () => {
  const etapa = (trilhaId: string, acao: EtapaRegistrada["acao"], dia: string, noPrazo: boolean | null, statusAtual: StatusDaTrilha = "APROVADA"): EtapaRegistrada => ({
    trilhaId,
    tipo: "SEM_VOO",
    acao,
    dia,
    prazo: noPrazo === null ? null : "2026-11-20",
    noPrazo,
    diasDeAtraso: noPrazo === null ? null : noPrazo ? 0 : 3,
    statusAtual,
    por: "Time A",
    motivo: null,
    evento: { id: trilhaId, codigo: trilhaId, nome: trilhaId, dataInicio: "2027-01-07", dataFim: "2027-01-09", cidade: null },
  });

  it("conta uma etapa por trilha (a primeira do período) e separa as que voltaram", () => {
    const cumprimento = cumprimentoDosPrazos([
      etapa("a", "ENVIADA_APROVACAO", "2026-11-10", true),
      etapa("a", "DEVOLVIDA", "2026-11-12", null),
      // O reenvio da mesma trilha depois da correção não conta de novo.
      etapa("a", "ENVIADA_APROVACAO", "2026-11-25", false),
      etapa("a", "APROVADA", "2026-11-26", false),
      etapa("b", "ENVIADA_APROVACAO", "2026-11-21", false),
      etapa("b", "DEVOLVIDA", "2026-11-22", null, "DEVOLVIDA"),
      etapa("c", "APROVADA", "2026-11-05", true),
      // Registro anterior aos prazos: conta como enviada, mas não entra no percentual.
      etapa("d", "ENVIADA_APROVACAO", "2026-11-02", null),
    ]);
    expect(cumprimento).toEqual({
      envios: { total: 3, noPrazo: 1, comAtraso: 1 },
      aprovacoes: { total: 2, noPrazo: 1, comAtraso: 1 },
      naoAprovadas: { total: 2, reenviadas: 1, comOTime: 1 },
    });
    expect(percentualNoPrazo(cumprimento.envios)).toBe(50);
  });

  it("sem nada para medir é 'sem dados', nunca 0% nem 100%", () => {
    expect(percentualNoPrazo(cumprimentoDosPrazos([]).envios)).toBeNull();
    expect(percentualNoPrazo({ total: 1, noPrazo: 0, comAtraso: 0 })).toBeNull();
    expect(percentualNoPrazo({ total: 3, noPrazo: 0, comAtraso: 3 })).toBe(0);
  });
});

describe("trilha em etapas a partir do quadro (para as listas)", () => {
  const contexto = { hoje: "2026-12-01", deCasa: (polo: string | null) => polo === "AM" };
  const nomes = (item: EventoDoQuadro) => etapasDoEventoDoQuadro(item, contexto).etapas.map((etapa) => `${etapa.nome}: ${etapa.estado}`);

  it("polo de casa: cinco etapas; fora dele, oito, numa linha só", () => {
    expect(nomes(evento("casa", "2027-01-08", { poloCodigo: "AM" }))).toEqual(["Vagas: FEITA", "Escala: ABERTA", "Aprovação: TRAVADA", "Comunicação: TRAVADA", "Logística: TRAVADA"]);
    expect(nomes(evento("fora", "2027-03-08"))).toEqual([
      "Vagas: FEITA",
      "Escala: ABERTA",
      "Aprovação: TRAVADA",
      "Escala de avião: ABERTA",
      "Aprovação do avião: TRAVADA",
      "Voos: TRAVADA",
      "Comunicação: TRAVADA",
      "Logística: TRAVADA",
    ]);
  });

  it("vaga sem número confirmado deixa a etapa Vagas aberta e trava as escalas", () => {
    const etapas = etapasDoEventoDoQuadro(evento("sem", "2027-01-08", { poloCodigo: "AM", vagasSemConfirmar: 2 }), contexto);
    expect(etapas).toMatchObject({ atual: "VAGAS", feitas: 0 });
    expect(etapas.etapas[0]!.itens[0]).toMatchObject({ ok: false, detalhe: "2 funções sem número confirmado." });
    expect(etapas.etapas[1]).toMatchObject({ estado: "TRAVADA", legenda: "Abre depois de Vagas" });
  });

  it("frente do avião aprovada com voo aberto e a local em andamento: a atual é a Escala, com Voos também aberta", () => {
    const etapas = etapasDoEventoDoQuadro(
      evento("voa", "2027-01-08", {
        pessoas: { COM_VOO: 4, SEM_VOO: 10 },
        voosEmitidos: 3,
        trilhas: { COM_VOO: { status: "APROVADA", enviadaEm: "2026-10-01", enviadaPor: "Juliana", devolucao: null } },
      }),
      contexto,
    );
    expect(etapas).toMatchObject({ atual: "ESCALA", emParalelo: ["VOOS"], feitas: 3, comAviao: true });
    expect(etapas.etapas.find((etapa) => etapa.chave === "VOOS")).toMatchObject({ estado: "ABERTA", legenda: "3 de 4 emitidos" });
    // Tudo aprovado, emitido e comunicado: sem hotel a pedir, o evento fica concluído.
    const tudo = etapasDoEventoDoQuadro(
      evento("fim", "2027-01-08", {
        pessoas: { COM_VOO: 4, SEM_VOO: 10 },
        voosEmitidos: 4,
        comunicada: true,
        trilhas: { COM_VOO: { status: "APROVADA", enviadaEm: "2026-10-01", enviadaPor: "Juliana", devolucao: null }, SEM_VOO: { status: "APROVADA", enviadaEm: "2026-11-29", enviadaPor: "Juliana", devolucao: null } },
      }),
      contexto,
    );
    expect(tudo).toMatchObject({ concluido: true, feitas: 8, atual: null });
  });
});

describe("texto das pessoas na trilha", () => {
  it("com voo mostra gente distinta; sem voo mostra gente distinta e as vagas somadas por função", () => {
    const evento = { vagas: 4, preenchidas: 2 };
    expect(textoDasPessoasNaTrilha({ tipo: "COM_VOO", pessoas: 0, evento })).toBe("Ninguém de avião");
    expect(textoDasPessoasNaTrilha({ tipo: "COM_VOO", pessoas: 1, evento })).toBe("1 de avião");
    expect(textoDasPessoasNaTrilha({ tipo: "COM_VOO", pessoas: 2, evento })).toBe("2 de avião");
    expect(textoDasPessoasNaTrilha({ tipo: "SEM_VOO", pessoas: 1, evento })).toBe("1 pessoa · 2 de 4 vagas");
    expect(textoDasPessoasNaTrilha({ tipo: "SEM_VOO", pessoas: 2, evento })).toBe("2 pessoas · 2 de 4 vagas");
    expect(textoDasPessoasNaTrilha({ tipo: "SEM_VOO", pessoas: 0, evento: { vagas: 4, preenchidas: 0 } })).toBe("Ninguém · 0 de 4 vagas");
    expect(textoDasPessoasNaTrilha({ tipo: "SEM_VOO", pessoas: 0, evento: { vagas: 0, preenchidas: 0 } })).toBe("Vagas não definidas");
    expect(textoDasPessoasNaTrilha({ tipo: "SEM_VOO", pessoas: 1234, evento: { vagas: 2000, preenchidas: 1500 } })).toBe("1.234 pessoas · 1.500 de 2.000 vagas");
  });

  it("a dica olha as pessoas distintas do evento; a trilha com voo não tem dica", () => {
    const dica = "Quem está em duas funções preenche as duas vagas e conta uma vez no total de pessoas.";
    const semDuplicar = { preenchidas: 5, pessoasDistintas: 5 };
    expect(dicaDasPessoasNaTrilha({ tipo: "COM_VOO", evento: semDuplicar })).toBeUndefined();
    expect(dicaDasPessoasNaTrilha({ tipo: "SEM_VOO", evento: semDuplicar })).toBeUndefined();
    const duplicada = { preenchidas: 6, pessoasDistintas: 5 };
    expect(dicaDasPessoasNaTrilha({ tipo: "COM_VOO", evento: duplicada })).toBeUndefined();
    expect(dicaDasPessoasNaTrilha({ tipo: "SEM_VOO", evento: duplicada })).toBe(dica);
  });
});

