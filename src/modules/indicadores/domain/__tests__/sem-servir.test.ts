import { describe, expect, it } from "vitest";

import {
  contaComoServiu,
  STATUS_DA_CONVOCACAO,
  cortarSemServir,
  type EventoDaSequencia,
  ordenarSemServir,
  type PessoaDaSequencia,
  type PessoaSemServir,
  quemEstaHaEventosSeguidosSemServir,
  rotuloDoBlocoSemServir,
  semServirNoRecorte,
  type ServicoNaSequencia,
  type StaffDosIndicadores,
  TETO_DO_BLOCO_SEM_SERVIR,
  verTodasSemServir,
} from "../staff";

// 30/11/2026, 12:00 em São Paulo (UTC−3, sem horário de verão).
const AGORA = new Date("2026-11-30T15:00:00.000Z");
const AM = "polo-am";
const POA = "polo-poa";

function pessoa(nome: string, extra: Partial<PessoaDaSequencia> = {}): PessoaDaSequencia {
  return { pessoaId: nome, nome, poloDoCadastroId: AM, poloDoVinculoId: null, ...extra };
}

function evento(id: string, inicio: string, extra: Partial<EventoDaSequencia> = {}): EventoDaSequencia {
  return { id, poloId: AM, inicio, cancelado: false, ...extra };
}

const serviu = (pessoaId: string, eventoId: string): ServicoNaSequencia => ({ pessoaId, eventoId });

describe("o que conta como serviu na sequência", () => {
  it("só quem aceitou (ACEITA); sugerida, convidada, recusada e cancelada ficam de fora", () => {
    expect(STATUS_DA_CONVOCACAO.filter((status) => contaComoServiu(status))).toEqual(["ACEITA"]);
  });
});

describe("sequência de eventos do polo sem servir", () => {
  it("entra quem está na sequência atual de 2 ou mais; quem está em 1 fica de fora", () => {
    const eventos = [
      evento("serviu", "2026-06-01T15:00:00.000Z"),
      evento("miss-1", "2026-08-01T15:00:00.000Z"),
      evento("miss-2", "2026-09-01T15:00:00.000Z"),
      evento("miss-3", "2026-10-01T15:00:00.000Z"),
    ];
    const pessoas = [pessoa("Caio"), pessoa("Lia"), pessoa("Nara")];
    const servicos = [serviu("Caio", "serviu"), serviu("Lia", "serviu"), serviu("Lia", "miss-1"), serviu("Nara", "serviu"), serviu("Nara", "miss-1"), serviu("Nara", "miss-2")];

    // Caio parou em junho e faltou os três seguintes. Lia serviu de novo em agosto e faltou dois. Nara só faltou o último.
    expect(quemEstaHaEventosSeguidosSemServir(pessoas, eventos, servicos, AGORA)).toEqual([
      { pessoaId: "Caio", nome: "Caio", eventosSemServir: 3, ultimoServico: "2026-06-01" },
      { pessoaId: "Lia", nome: "Lia", eventosSemServir: 2, ultimoServico: "2026-08-01" },
    ]);
  });

  it("a sequência atual para no evento servido mais recente; um buraco antigo não conta", () => {
    const eventos = [
      evento("antigo-1", "2026-05-01T15:00:00.000Z"),
      evento("antigo-2", "2026-06-01T15:00:00.000Z"),
      evento("serviu", "2026-08-01T15:00:00.000Z"),
      evento("depois", "2026-10-01T15:00:00.000Z"),
    ];
    const pessoas = [pessoa("Rui"), pessoa("Eva")];
    const servicos = [serviu("Rui", "serviu"), serviu("Eva", "depois")];

    const lista = quemEstaHaEventosSeguidosSemServir(pessoas, eventos, servicos, AGORA);
    // Rui: duas faltas, um evento servido e uma falta depois. A sequência de agora é 1.
    // Eva: o mais recente foi servido, então a sequência zera mesmo com faltas antes.
    expect(lista).toEqual([]);
  });

  it("evento cancelado não soma e não quebra, mesmo que a pessoa estivesse na escala dele", () => {
    const eventos = [
      evento("serviu", "2026-06-01T15:00:00.000Z"),
      evento("cancelado-1", "2026-07-01T15:00:00.000Z", { cancelado: true }),
      evento("miss-1", "2026-08-01T15:00:00.000Z"),
      evento("cancelado-2", "2026-09-01T15:00:00.000Z", { cancelado: true }),
      evento("miss-2", "2026-10-01T15:00:00.000Z"),
    ];
    const servicos = [serviu("Lia", "serviu"), serviu("Lia", "cancelado-1"), serviu("Lia", "cancelado-2")];

    expect(quemEstaHaEventosSeguidosSemServir([pessoa("Lia")], eventos, servicos, AGORA)).toEqual([
      { pessoaId: "Lia", nome: "Lia", eventosSemServir: 2, ultimoServico: "2026-06-01" },
    ]);
  });

  it("sem polo no cadastro vale o do vínculo; com os dois, vale o do cadastro; servir em outro polo não conta", () => {
    const eventos = [
      evento("am-1", "2026-09-01T15:00:00.000Z", { poloId: AM }),
      evento("am-2", "2026-10-01T15:00:00.000Z", { poloId: AM }),
      evento("poa-1", "2026-09-15T15:00:00.000Z", { poloId: POA }),
      evento("poa-2", "2026-10-15T15:00:00.000Z", { poloId: POA }),
      evento("poa-3", "2026-11-15T15:00:00.000Z", { poloId: POA }),
      evento("sem-polo", "2026-11-20T15:00:00.000Z", { poloId: null }),
    ];
    const pessoas = [
      pessoa("Otto", { poloDoCadastroId: null, poloDoVinculoId: POA }),
      pessoa("Bia", { poloDoCadastroId: AM, poloDoVinculoId: POA }),
      pessoa("Sem", { poloDoCadastroId: null, poloDoVinculoId: null }),
    ];
    // Otto serviu num evento de Americana: não é o polo dele, não quebra nem vira último serviço.
    const servicos = [serviu("Otto", "am-2"), serviu("Bia", "poa-3")];

    expect(quemEstaHaEventosSeguidosSemServir(pessoas, eventos, servicos, AGORA)).toEqual([
      { pessoaId: "Otto", nome: "Otto", eventosSemServir: 3, ultimoServico: null },
      { pessoaId: "Bia", nome: "Bia", eventosSemServir: 2, ultimoServico: null },
    ]);
  });

  it("quem nunca serviu no polo acumula todos os eventos já ocorridos", () => {
    const eventos = [
      evento("um", "2024-01-10T15:00:00.000Z"),
      evento("dois", "2026-10-01T15:00:00.000Z"),
    ];

    expect(quemEstaHaEventosSeguidosSemServir([pessoa("Lia")], eventos, [], AGORA)).toEqual([
      { pessoaId: "Lia", nome: "Lia", eventosSemServir: 2, ultimoServico: null },
    ]);
  });

  it("só evento que já começou entra: futuro não soma, não quebra e não é o último serviço", () => {
    const eventos = [
      evento("passado-1", "2026-09-01T15:00:00.000Z"),
      evento("passado-2", "2026-10-01T15:00:00.000Z"),
      evento("no-instante", AGORA.toISOString()),
      evento("um-segundo-depois", "2026-11-30T15:00:01.000Z"),
      evento("futuro", "2026-12-15T15:00:00.000Z"),
    ];
    const pessoas = [pessoa("Lia"), pessoa("Nara")];
    // Lia está na escala do futuro e do que começa daqui a um segundo: nenhum dos dois conta.
    const servicos = [serviu("Lia", "futuro"), serviu("Lia", "um-segundo-depois"), serviu("Nara", "futuro")];

    expect(quemEstaHaEventosSeguidosSemServir(pessoas, eventos, servicos, AGORA)).toEqual([
      { pessoaId: "Lia", nome: "Lia", eventosSemServir: 3, ultimoServico: null },
      { pessoaId: "Nara", nome: "Nara", eventosSemServir: 3, ultimoServico: null },
    ]);
  });

  it("a data do último serviço é o dia do início em São Paulo", () => {
    // 01/12 01:30 UTC ainda é 30/11 às 22:30 em São Paulo.
    const eventos = [
      evento("serviu", "2026-12-01T01:30:00.000Z"),
      evento("miss-1", "2026-12-10T15:00:00.000Z"),
      evento("miss-2", "2026-12-20T15:00:00.000Z"),
    ];
    const agora = new Date("2026-12-21T15:00:00.000Z");

    expect(quemEstaHaEventosSeguidosSemServir([pessoa("Lia")], eventos, [serviu("Lia", "serviu")], agora)).toEqual([
      { pessoaId: "Lia", nome: "Lia", eventosSemServir: 2, ultimoServico: "2026-11-30" },
    ]);
  });

  it("no mesmo instante, o id maior é o mais recente", () => {
    const inicio = "2026-10-01T15:00:00.000Z";
    const eventos = [evento("c", inicio), evento("m", inicio), evento("z", inicio)];
    // "z" e "m" vêm antes de "c". Servir só em "c" deixa os dois de id maior na sequência.
    expect(quemEstaHaEventosSeguidosSemServir([pessoa("Lia")], eventos, [serviu("Lia", "c")], AGORA)).toEqual([
      { pessoaId: "Lia", nome: "Lia", eventosSemServir: 2, ultimoServico: "2026-10-01" },
    ]);
  });

  it("a sequência calculada sai na ordem de ordenarSemServir", () => {
    const eventos = [evento("um", "2026-08-01T15:00:00.000Z"), evento("dois", "2026-09-01T15:00:00.000Z"), evento("tres", "2026-10-01T15:00:00.000Z")];
    const pessoas = [pessoa("Érica"), pessoa("Ana"), pessoa("Bruno")];
    const servicos = [serviu("Ana", "um"), serviu("Érica", "um")];

    // Bruno nunca serviu (3). Ana e Érica serviram o mais antigo e faltaram os dois seguintes: mesma data, nome decide.
    expect(quemEstaHaEventosSeguidosSemServir(pessoas, eventos, servicos, AGORA).map((item) => item.nome)).toEqual(["Bruno", "Ana", "Érica"]);
  });
});

describe("ordem do bloco sem servir", () => {
  const linha = (nome: string, eventosSemServir: number, ultimoServico: string | null): PessoaSemServir => ({
    pessoaId: nome,
    nome,
    eventosSemServir,
    ultimoServico,
  });

  it("maior sequência primeiro; no empate, o último serviço mais antigo, e quem nunca serviu vem antes", () => {
    const lista = [
      linha("Érica", 2, "2026-06-01"),
      linha("Caio", 2, "2026-01-01"),
      linha("Ana", 2, "2026-01-01"),
      linha("Davi", 2, null),
      linha("Bruno", 4, "2026-11-01"),
    ];

    // Bruno tem 4, mesmo com serviço recente. Davi nunca serviu: é o mais antigo do empate em 2.
    // Janeiro vem antes de junho. Ana e Caio têm a mesma data: o nome em pt-BR fecha.
    expect(ordenarSemServir(lista).map((item) => item.nome)).toEqual(["Bruno", "Davi", "Ana", "Caio", "Érica"]);
  });
});

function staff(nome: string, pessoaId: string, extra: Partial<StaffDosIndicadores> = {}): StaffDosIndicadores {
  return {
    pessoaId,
    nome,
    poloCodigo: "AM",
    poloNome: "Americana",
    funcoes: [{ codigo: "STAFF", nome: "Staff" }],
    serviu: 0,
    convocacoes: 0,
    desmarcou: 0,
    enquetesRecebidas: 0,
    enquetesRespondidas: 0,
    ultimoEvento: null,
    ...extra,
  };
}

describe("recorte do bloco na dash", () => {
  const lista = [
    { pessoaId: "ana", nome: "Ana", eventosSemServir: 3, ultimoServico: null },
    { pessoaId: "bia", nome: "Bia", eventosSemServir: 2, ultimoServico: "2026-01-01" },
    { pessoaId: "caio", nome: "Caio", eventosSemServir: 2, ultimoServico: null },
  ];
  const pessoas = [
    staff("Ana", "ana"),
    staff("Bia", "bia", { poloCodigo: "POA", poloNome: "Porto Alegre", funcoes: [{ codigo: "DJ", nome: "DJ" }] }),
  ];

  it("polo e função limitam no servidor; a linha que sai não leva polo nem função", () => {
    expect(semServirNoRecorte(lista, pessoas, { polo: null, funcao: null }).map((item) => item.nome)).toEqual(["Ana", "Bia"]);
    const doPolo = semServirNoRecorte(lista, pessoas, { polo: "POA", funcao: null });
    expect(doPolo).toEqual([{ pessoaId: "bia", nome: "Bia", eventosSemServir: 2, ultimoServico: "2026-01-01" }]);
    expect(Object.keys(doPolo[0]!).sort()).toEqual(["eventosSemServir", "nome", "pessoaId", "ultimoServico"]);
    expect(doPolo[0]).not.toHaveProperty("poloNome");
    expect(doPolo[0]).not.toHaveProperty("funcoes");
    expect(semServirNoRecorte(lista, pessoas, { polo: null, funcao: "DJ" }).map((item) => item.pessoaId)).toEqual(["bia"]);
    expect(semServirNoRecorte(lista, pessoas, { polo: "AM", funcao: "DJ" })).toEqual([]);
  });
});

describe("teto do bloco sem servir", () => {
  const linha = (indice: number): PessoaSemServir => ({ pessoaId: `p${indice}`, nome: `Pessoa ${indice}`, eventosSemServir: 2, ultimoServico: null });
  const doze = Array.from({ length: 12 }, (_, indice) => linha(indice));

  it("mostra 8 e o chip leva o total; semServir=todos abre a lista e outro valor fica no teto", () => {
    expect(TETO_DO_BLOCO_SEM_SERVIR).toBe(8);
    const visiveis = cortarSemServir(doze, verTodasSemServir(undefined));
    expect(visiveis).toHaveLength(8);
    expect(visiveis.map((item) => item.pessoaId)).toEqual(doze.slice(0, 8).map((item) => item.pessoaId));
    expect(rotuloDoBlocoSemServir(doze.length)).toBe("12 pessoas");
    expect(rotuloDoBlocoSemServir(1)).toBe("1 pessoa");
    expect(cortarSemServir(doze, verTodasSemServir("todos"))).toHaveLength(12);
    expect(verTodasSemServir("tudo")).toBe(false);
    expect(verTodasSemServir(["todos"])).toBe(false);
    expect(cortarSemServir(doze, verTodasSemServir("tudo"))).toHaveLength(8);
  });
});
