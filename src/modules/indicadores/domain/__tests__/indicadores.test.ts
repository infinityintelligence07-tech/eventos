import { describe, expect, it } from "vitest";

import { type EventoDosIndicadores, intervaloParaLer, montarIndicadoresGerais, type PedidoDosIndicadores } from "../geral";
import { lerPeriodo, lerPeriodoDoStaff, periodoAnterior, periodoDoAno, periodoDoMes, periodoSeguinte } from "../periodo";
import { agruparPorPolo, lerFiltrosDoStaff, limiteDoStaff, montarIndicadoresDoStaff, type StaffDosIndicadores } from "../staff";

const HOJE = "2026-11-30";

describe("período da Dashboard", () => {
  it("sem referência vale o mês de hoje; `ate` é o primeiro dia depois do período", () => {
    expect(lerPeriodo({}, HOJE)).toMatchObject({ tipo: "mes", referencia: "2026-11", de: "2026-11-01", ate: "2026-12-01", rotulo: "Novembro de 2026", rotuloCurto: "nov" });
  });

  it("dezembro termina em janeiro do ano seguinte e o anterior a janeiro é dezembro do ano anterior", () => {
    expect(periodoDoMes(2026, 12)).toMatchObject({ de: "2026-12-01", ate: "2027-01-01" });
    expect(periodoAnterior(periodoDoMes(2026, 1))).toMatchObject({ referencia: "2025-12", rotuloCurto: "dez" });
    expect(periodoSeguinte(periodoDoMes(2026, 12))).toMatchObject({ referencia: "2027-01" });
  });

  it("no ano, a referência de mês vira o ano dela; voltando para mês cai no mês de hoje (ano atual) ou em janeiro", () => {
    expect(lerPeriodo({ periodo: "ano", ref: "2025-03" }, HOJE)).toMatchObject({ tipo: "ano", referencia: "2025", de: "2025-01-01", ate: "2026-01-01", rotuloCurto: "2025" });
    expect(lerPeriodo({ ref: "2026" }, HOJE).referencia).toBe("2026-11");
    expect(lerPeriodo({ ref: "2025" }, HOJE).referencia).toBe("2025-01");
    expect(periodoAnterior(periodoDoAno(2026)).referencia).toBe("2025");
  });

  it("referência inválida ou fora do alcance vale hoje", () => {
    for (const ref of ["abc", "2026-13", "1999-05", "2040-01", "2026-1"]) expect(lerPeriodo({ ref }, HOJE).referencia).toBe("2026-11");
  });

  it("o gráfico do ano e a comparação pedem um intervalo só", () => {
    expect(intervaloParaLer(periodoDoMes(2026, 11))).toEqual({ de: "2026-01-01", ate: "2027-01-01" });
    expect(intervaloParaLer(periodoDoMes(2026, 1))).toEqual({ de: "2025-12-01", ate: "2027-01-01" });
    expect(intervaloParaLer(periodoDoAno(2026))).toEqual({ de: "2025-01-01", ate: "2027-01-01" });
  });

  it("o período do staff termina hoje (amanhã, exclusivo)", () => {
    expect(lerPeriodoDoStaff(undefined, HOJE)).toMatchObject({ chave: "12-meses", de: "2025-11-30", ate: "2026-12-01", rotulo: "Últimos 12 meses" });
    expect(lerPeriodoDoStaff("este-ano", HOJE)).toMatchObject({ de: "2026-01-01", rotulo: "Em 2026" });
    expect(lerPeriodoDoStaff("tudo", HOJE)).toMatchObject({ de: null });
    expect(lerPeriodoDoStaff("qualquer", "2028-02-29")).toMatchObject({ chave: "12-meses", de: "2027-02-28" });
  });
});

function evento(dados: Partial<EventoDosIndicadores> & { id: string; dataInicio: string }): EventoDosIndicadores {
  return {
    codigo: dados.id.toUpperCase(),
    nome: dados.id,
    dataFim: dados.dataInicio,
    poloCodigo: "AM",
    poloNome: "Americana",
    tipoSigla: "ASM",
    statusEscala: "SEM_ESCALA",
    vagas: 0,
    preenchidas: 0,
    pessoas: 0,
    custosDoStaffCentavos: 0,
    ...dados,
  };
}

const pedido = (eventoId: string, dados: Partial<PedidoDosIndicadores> = {}): PedidoDosIndicadores => ({ eventoId, tipo: "VOO", situacao: "EMITIDO", valorCentavos: 100_000, dataSolicitacao: "2026-09-01", ...dados });

describe("Dashboard · Geral", () => {
  const eventos = [
    evento({ id: "a", dataInicio: "2026-11-05", statusEscala: "APROVADA", vagas: 10, preenchidas: 8, pessoas: 8, custosDoStaffCentavos: 300_000 }),
    evento({ id: "b", dataInicio: "2026-11-20", statusEscala: "COMUNICADA", vagas: 5, preenchidas: 7, pessoas: 5, poloCodigo: "POA", poloNome: "Porto Alegre" }),
    evento({ id: "c", dataInicio: "2026-11-25", statusEscala: "AGUARDANDO_APROVACAO", vagas: 4, preenchidas: 1, pessoas: 1 }),
    evento({ id: "d", dataInicio: "2026-11-28", statusEscala: "DEVOLVIDA" }),
    evento({ id: "e", dataInicio: "2026-11-30", poloCodigo: null, poloNome: null }),
    evento({ id: "outubro", dataInicio: "2026-10-10", statusEscala: "APROVADA", custosDoStaffCentavos: 50_000 }),
    evento({ id: "marco", dataInicio: "2026-03-10", custosDoStaffCentavos: 20_000 }),
  ];
  const pedidos = [
    pedido("a", { dataSolicitacao: "2026-08-07" }), // 90 dias antes
    pedido("a", { situacao: "PEDIDO", valorCentavos: null, dataSolicitacao: "2026-10-26" }), // 10 dias antes
    pedido("a", { situacao: "CANCELADO", valorCentavos: 70_000 }),
    pedido("b", { situacao: "ALTERADO", valorCentavos: 90_000, dataSolicitacao: "2026-09-21" }), // 60 dias antes
    pedido("b", { tipo: "HOSPEDAGEM", valorCentavos: 250_000 }),
    pedido("b", { tipo: "HOSPEDAGEM", situacao: "PEDIDO", valorCentavos: 999_999 }),
    pedido("outubro", { valorCentavos: 40_000 }),
  ];
  const indicadores = montarIndicadoresGerais({ periodo: periodoDoMes(2026, 11), eventos, pedidos, pessoas: 12, pessoasNoAnterior: 3, prazoDeVooDias: 60, hoje: HOJE });

  it("conta as escalas por situação e só as vagas que existem", () => {
    expect(indicadores.eventos).toBe(5);
    expect(indicadores.escalas).toEqual({ feitas: 2, aguardando: 1, emMontagem: 1, semEscala: 1, vagas: 19, preenchidas: 14 });
  });

  it("voos: comprados, aguardando e cancelados; a antecedência e o prazo ignoram os cancelados", () => {
    expect(indicadores.voos).toEqual({
      pedidos: 4,
      comprados: 1,
      aguardando: 2,
      cancelados: 1,
      antecedenciaMediaDias: 53,
      depoisDoPrazo: 1,
      prazoDias: 60,
      valorMedioCentavos: 100_000,
      gastoCentavos: 100_000,
    });
  });

  it("custo: staff aprovado mais as compras da agência com valor; pedido sem compra e cancelado não entram", () => {
    expect(indicadores.custos).toEqual({ staffCentavos: 300_000, voosCentavos: 100_000, hospedagemCentavos: 250_000, totalCentavos: 650_000, porEventoCentavos: 130_000 });
    expect(indicadores.custoPorEvento.map((linha) => [linha.id, linha.totalCentavos])).toEqual([
      ["a", 400_000],
      ["b", 250_000],
      ["c", 0],
      ["d", 0],
      ["e", 0],
    ]);
  });

  it("compara com o mês anterior e soma as participações", () => {
    expect(indicadores.comparacoes).toEqual({
      escalasFeitas: { atual: 2, anterior: 1, rotuloDoAnterior: "out" },
      voosPedidos: { atual: 4, anterior: 1, rotuloDoAnterior: "out" },
      custoCentavos: { atual: 650_000, anterior: 90_000, rotuloDoAnterior: "out" },
      pessoas: { atual: 12, anterior: 3, rotuloDoAnterior: "out" },
    });
    expect(indicadores.pessoas).toBe(12);
    expect(indicadores.participacoes).toBe(14);
  });

  it("pessoa em duas funções entra uma vez nas pessoas e duas nas vagas preenchidas", () => {
    const resultado = montarIndicadoresGerais({
      periodo: periodoDoMes(2026, 11),
      eventos: [evento({ id: "dupla", dataInicio: "2026-11-10", statusEscala: "APROVADA", vagas: 2, preenchidas: 2, pessoas: 1 })],
      pedidos: [],
      pessoas: 1,
      pessoasNoAnterior: 0,
      prazoDeVooDias: 60,
      hoje: HOJE,
    });
    expect(resultado.pessoas).toBe(1);
    expect(resultado.participacoes).toBe(1);
    expect(resultado.escalas).toMatchObject({ vagas: 2, preenchidas: 2 });
    expect(resultado.custoPorEvento[0]).toMatchObject({ id: "dupla", pessoas: 1 });
  });

  it("os 12 meses do ano; a média considera só os meses que já começaram", () => {
    const { meses, totalCentavos, mediaPorMesCentavos } = indicadores.custosDoAno;
    expect(meses).toHaveLength(12);
    expect(meses.filter((mes) => mes.totalCentavos > 0).map((mes) => [mes.mes, mes.totalCentavos])).toEqual([
      [3, 20_000],
      [10, 90_000],
      [11, 650_000],
    ]);
    expect(totalCentavos).toBe(760_000);
    expect(mediaPorMesCentavos).toBe(Math.round(760_000 / 11));
  });

  it("por polo: mais eventos primeiro; evento sem polo fica em 'Sem polo'", () => {
    expect(indicadores.porPolo).toEqual([
      { codigo: "AM", nome: "Americana", eventos: 3, escalasFeitas: 1, custoCentavos: 400_000, custoPorEventoCentavos: 133_333 },
      { codigo: "POA", nome: "Porto Alegre", eventos: 1, escalasFeitas: 1, custoCentavos: 250_000, custoPorEventoCentavos: 250_000 },
      { codigo: null, nome: "Sem polo", eventos: 1, escalasFeitas: 0, custoCentavos: 0, custoPorEventoCentavos: 0 },
    ]);
  });

  it("período sem evento: zeros e médias vazias, sem dividir por zero", () => {
    const vazio = montarIndicadoresGerais({ periodo: periodoDoMes(2027, 2), eventos: [], pedidos: [], pessoas: 0, pessoasNoAnterior: 0, prazoDeVooDias: 60, hoje: HOJE });
    expect(vazio.eventos).toBe(0);
    expect(vazio.custos.porEventoCentavos).toBeNull();
    expect(vazio.voos.antecedenciaMediaDias).toBeNull();
    expect(vazio.voos.valorMedioCentavos).toBeNull();
    expect(vazio.custosDoAno.mediaPorMesCentavos).toBeNull();
    expect(vazio.porPolo).toEqual([]);
  });
});

function pessoa(nome: string, dados: Partial<StaffDosIndicadores> = {}): StaffDosIndicadores {
  return {
    pessoaId: nome.toLowerCase(),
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
    ...dados,
  };
}

describe("Dashboard · Staff", () => {
  const opcoes = { polos: [{ codigo: "AM" }, { codigo: "POA" }], funcoes: [{ codigo: "STAFF" }, { codigo: "DJ" }] };
  const staff = [
    pessoa("Ana", { serviu: 10, convocacoes: 10, enquetesRecebidas: 4, enquetesRespondidas: 4 }),
    pessoa("Bruno", { serviu: 2, convocacoes: 6, desmarcou: 4, enquetesRecebidas: 4, enquetesRespondidas: 1 }),
    pessoa("Carla", { serviu: 6, convocacoes: 8, desmarcou: 2, enquetesRecebidas: 4, enquetesRespondidas: 0, poloCodigo: "POA", poloNome: "Porto Alegre" }),
    pessoa("Davi", { enquetesRecebidas: 2, enquetesRespondidas: 0, funcoes: [{ codigo: "DJ", nome: "DJ" }] }),
    pessoa("Érica", { poloCodigo: null, poloNome: null, funcoes: [] }),
  ];
  const filtros = lerFiltrosDoStaff({}, opcoes);

  it("os filtros da URL só aceitam o que existe; o padrão é quem mais serviu, separado por polo", () => {
    expect(filtros).toEqual({ polo: null, funcao: null, busca: "", ordem: "serviu", porPolo: true });
    expect(lerFiltrosDoStaff({ polo: "XX", funcao: "DJ", ordem: "nada", agrupar: "nao", busca: "  ana " }, opcoes)).toEqual({ polo: null, funcao: "DJ", busca: "ana", ordem: "serviu", porPolo: false });
    expect([limiteDoStaff(undefined), limiteDoStaff("100"), limiteDoStaff("3"), limiteDoStaff("x")]).toEqual([50, 100, 50, 50]);
  });

  it("números do período", () => {
    expect(montarIndicadoresDoStaff(staff, filtros).numeros).toEqual({
      cadastrados: 5,
      serviram: 3,
      participacoes: 18,
      mediaPorPessoa: 6,
      desmarcacoes: 6,
      convocacoes: 24,
      taxaDeDesmarcacao: 25,
      taxaDeResposta: 36,
      nuncaResponderam: 2,
    });
  });

  it("destaques: cada bloco só com quem tem o que mostrar, na ordem certa", () => {
    const { destaques } = montarIndicadoresDoStaff(staff, filtros);
    const nomes = (lista: StaffDosIndicadores[]) => lista.map((item) => item.nome);
    expect(nomes(destaques.maisServem)).toEqual(["Ana", "Carla", "Bruno"]);
    expect(nomes(destaques.maisDesmarcam)).toEqual(["Bruno", "Carla"]);
    expect(nomes(destaques.maisRespondem)).toEqual(["Ana", "Bruno"]);
    // Quem recebeu mais enquetes e não respondeu nenhuma vem primeiro; quem não recebeu enquete não aparece.
    expect(nomes(destaques.nuncaRespondem)).toEqual(["Carla", "Davi"]);
  });

  it("polo e função filtram números e destaques; a busca filtra só a tabela (sem acento, sem caixa)", () => {
    const doPolo = montarIndicadoresDoStaff(staff, lerFiltrosDoStaff({ polo: "POA" }, opcoes));
    expect(doPolo.numeros.cadastrados).toBe(1);
    expect(doPolo.destaques.maisServem.map((item) => item.nome)).toEqual(["Carla"]);

    const comBusca = montarIndicadoresDoStaff(staff, lerFiltrosDoStaff({ busca: "ERICA" }, opcoes));
    expect(comBusca.pessoas.map((item) => item.nome)).toEqual(["Érica"]);
    expect(comBusca.numeros.cadastrados).toBe(5);
    expect(comBusca.destaques.maisServem).toHaveLength(3);
  });

  it("ordens da tabela", () => {
    const ordem = (nome: string) => montarIndicadoresDoStaff(staff, lerFiltrosDoStaff({ ordem: nome }, opcoes)).pessoas.map((item) => item.nome);
    expect(ordem("serviu")).toEqual(["Ana", "Carla", "Bruno", "Davi", "Érica"]);
    expect(ordem("desmarcou")).toEqual(["Bruno", "Carla", "Ana", "Davi", "Érica"]);
    expect(ordem("responde")).toEqual(["Ana", "Bruno", "Carla", "Davi", "Érica"]);
    expect(ordem("nao-responde")).toEqual(["Carla", "Davi", "Bruno", "Ana", "Érica"]);
    expect(ordem("nome")).toEqual(["Ana", "Bruno", "Carla", "Davi", "Érica"]);
  });

  it("blocos por polo em ordem alfabética, 'Sem polo' por último; o limite corta as pessoas, não o total do bloco", () => {
    const { pessoas } = montarIndicadoresDoStaff(staff, filtros);
    expect(agruparPorPolo(pessoas, true, 50).map((grupo) => [grupo.poloNome, grupo.total, grupo.pessoas.map((item) => item.nome)])).toEqual([
      ["Americana", 3, ["Ana", "Bruno", "Davi"]],
      ["Porto Alegre", 1, ["Carla"]],
      ["Sem polo", 1, ["Érica"]],
    ]);
    expect(agruparPorPolo(pessoas, true, 2).map((grupo) => [grupo.poloNome, grupo.total, grupo.pessoas.length])).toEqual([["Americana", 3, 2]]);
    expect(agruparPorPolo(pessoas, false, 4)).toMatchObject([{ total: 5, pessoas: [{ nome: "Ana" }, { nome: "Carla" }, { nome: "Bruno" }, { nome: "Davi" }] }]);
    expect(agruparPorPolo([], true, 50)).toEqual([]);
  });

  it("sem ninguém: médias e taxas vazias", () => {
    expect(montarIndicadoresDoStaff([], filtros).numeros).toMatchObject({ cadastrados: 0, mediaPorPessoa: null, taxaDeDesmarcacao: null, taxaDeResposta: null });
  });
});
