import { describe, expect, it } from "vitest";

import { idDemo } from "../ids";
import { type EntradaDoPlano, type EventoDaDemo, montarPlano, type PessoaDaDemo, PISO_DO_HISTORICO } from "../plano";

const HOJE = new Date("2027-07-27T21:00:00.000Z");
const DESDE = new Date("2026-12-15T03:00:00.000Z");
const PRAZOS = { COM_VOO: { liberacao: 100, envio: 95, aprovacao: 90 }, SEM_VOO: { liberacao: 40, envio: 37, aprovacao: 35 } };

const id = (prefixo: string, n: number) => `${prefixo}000000-0000-7000-8000-${String(n).padStart(12, "0")}`;

const FUNCOES = [
  ["LIDER_MC", "Líder de Masterclass"],
  ["STAFF", "Staff"],
  ["STAFF_LIDER", "Staff líder"],
  ["LIDER_EVENTO", "Líder do evento"],
  ["LIDER", "Líder de Confronto"],
  ["DJ", "DJ"],
  ["SOCIAL_MEDIA", "Social media"],
  ["FOTOGRAFO", "Fotógrafo"],
  ["CAMARIM", "Staff camarim"],
].map(([codigo, nome], i) => ({ id: id("f0", i + 1), codigo: codigo!, nome: nome! }));

const UFS = [
  ["SP", "São Paulo"],
  ["SC", "Florianópolis"],
  ["RS", "Porto Alegre"],
  ["GO", "Goiânia"],
] as const;

/** 120 pessoas em quatro estados, todas habilitadas em tudo, metade com carro. */
const PESSOAS: PessoaDaDemo[] = Array.from({ length: 120 }, (_, i) => ({
  id: id("a0", i + 1),
  uf: UFS[i % 4]![0],
  cidade: UFS[i % 4]![1],
  sexo: i % 2 === 0 ? "F" : "M",
  funcoes: FUNCOES.map((funcao) => funcao.id),
  lugares: i % 2 === 0 ? 5 : null,
}));

function evento(n: number, dia: string, tipoSigla: string, extra: Partial<EventoDaDemo> = {}): EventoDaDemo {
  return {
    id: id("e0", n),
    tipoSigla,
    tipoNome: tipoSigla === "MC" ? "Masterclass" : "Confronto",
    codigo: `${tipoSigla}${n}`,
    inicio: new Date(`${dia}T12:00:00.000Z`),
    fim: new Date(`${dia}T22:00:00.000Z`),
    statusEscala: "SEM_ESCALA",
    aprovadoEm: null,
    aprovadoPor: null,
    semVoo: false,
    semHospedagem: false,
    local: { nome: "Centro de Eventos", cidade: "São Paulo", uf: "SP" },
    funcoesHabilitadas: [],
    ...extra,
  };
}

const EVENTOS: EventoDaDemo[] = [
  evento(1, "2026-11-20", "ASM"), // antes do começo do histórico
  evento(2, "2026-12-20", "ASM"),
  evento(3, "2027-02-10", "MC"),
  evento(4, "2027-03-15", "CONF"),
  evento(5, "2027-05-05", "ASM"),
  evento(6, "2027-07-20", "MC"),
  evento(7, "2027-07-30", "MC"), // daqui a 3 dias: concluída
  evento(8, "2027-08-10", "ASM"), // 14 dias: tudo aprovado
  evento(9, "2027-08-31", "ASM"), // 35 dias: sem voo no prazo de aprovação
  evento(10, "2027-09-20", "ASM"), // 55 dias: só a trilha com voo
  evento(11, "2027-10-15", "ASM"), // 80 dias: com voo aprovada há pouco
  evento(12, "2027-10-28", "CONF"), // 93 dias: com voo com a líder
  evento(13, "2027-12-10", "ASM"), // longe demais
  evento(14, "2027-08-25", "MC"), // 29 dias: Masterclass em montagem
  evento(15, "2027-10-01", "MC"), // Masterclass longe demais
];

function entrada(extra: Partial<EntradaDoPlano> = {}): EntradaDoPlano {
  return {
    eventos: EVENTOS,
    escalas: [],
    funcoes: FUNCOES,
    pessoas: PESSOAS,
    ocupacoes: [],
    hoje: HOJE,
    desde: DESDE,
    prazos: PRAZOS,
    modeloDeEscalacaoId: id("d0", 1),
    copiar: (contexto) => ({ texto: `Olá, ${contexto.evento.codigo}`, dadosHash: `hash-${contexto.evento.codigo}`, pronta: true }),
    custear: (pedido) => {
      const viagem = pedido.viagem ? { precoLitroCentavos: 650, combustivelCentavos: Math.round((pedido.viagem.km * 2 * 650) / pedido.viagem.consumoKmL), pedagioCentavos: pedido.viagem.pedagioCentavos * 2, depreciacaoCentavos: 1000 } : null;
      const totalDaViagem = viagem ? viagem.combustivelCentavos + viagem.pedagioCentavos + viagem.depreciacaoCentavos : 0;
      const nivel = pedido.viagem && pedido.viagem.consumoKmL < 7 ? "CRITICO" : "NENHUM";
      return {
        itens: [{ categoria: "ALIMENTACAO", regraCustoId: null, descricao: "Alimentação", quantidade: pedido.dias, valorCentavos: 4000 }],
        viagem: viagem && { ...viagem, totalCentavos: totalDaViagem, nivel },
        totalCentavos: 4000 * pedido.dias + totalDaViagem,
        nivel,
      };
    },
    ...extra,
  };
}

const doEvento = (linhas: Record<string, unknown>[], n: number) => linhas.filter((linha) => linha.evento_id === id("e0", n));

describe("plano do seed completo", () => {
  const plano = montarPlano(entrada());
  const escalaDoEvento = new Map(plano.escalas.map((escala) => [escala.id as string, escala.evento_id as string]));
  const convocacoesDe = (n: number) => plano.convocacoes.filter((c) => escalaDoEvento.get(c.escala_id as string) === id("e0", n));
  const statusDe = (n: number) => plano.eventosAlterados.find((item) => item.id === id("e0", n))?.depois.status_escala;

  it("a mesma entrada gera o mesmo plano", () => {
    expect(JSON.stringify(montarPlano(entrada()))).toBe(JSON.stringify(plano));
  });

  it("cria a escala e a equipe de todo evento dentro do alcance, e de nenhum fora", () => {
    for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14]) expect(doEvento(plano.escalas, n).length, `evento ${n}`).toBeGreaterThan(0);
    for (const n of [1, 13, 15]) expect(doEvento(plano.escalas, n), `evento ${n}`).toHaveLength(0);
    expect(plano.escalas.every((escala) => escala.origem === "MANUAL" && escala.status === "ABERTA")).toBe(true);
    expect(doEvento(plano.escalas, 3).map((escala) => escala.quantidade_vagas)).toEqual([1, 2]);
    expect(convocacoesDe(5).filter((c) => c.status === "ACEITA")).toHaveLength(14);
  });

  it("ninguém fica em dois eventos no mesmo dia nem duas vezes no mesmo evento", () => {
    const vistos = new Set<string>();
    for (const c of plano.convocacoes) {
      const chave = `${escalaDoEvento.get(c.escala_id as string)}:${c.pessoa_id}`;
      expect(vistos.has(chave)).toBe(false);
      vistos.add(chave);
    }
    const mesmoDia = montarPlano(entrada({ eventos: [evento(21, "2027-03-01", "ASM"), evento(22, "2027-03-01", "ASM")] }));
    const pessoas = mesmoDia.convocacoes.filter((c) => c.status === "ACEITA").map((c) => c.pessoa_id);
    expect(new Set(pessoas).size).toBe(pessoas.length);
  });

  it("respeita quem já está ocupado por convocação de verdade", () => {
    const ocupado = PESSOAS[0]!.id;
    const comOcupacao = montarPlano(entrada({ ocupacoes: PESSOAS.map((pessoa) => ({ pessoaId: pessoa.id, de: "2027-05-05", ate: "2027-05-05" })) }));
    const escalas = new Map(comOcupacao.escalas.map((escala) => [escala.id as string, escala.evento_id as string]));
    expect(comOcupacao.convocacoes.filter((c) => escalas.get(c.escala_id as string) === id("e0", 5))).toHaveLength(0);
    expect(comOcupacao.convocacoes.some((c) => c.pessoa_id === ocupado)).toBe(true);
  });

  it("o status da escala segue as trilhas até onde o evento chegou na data de hoje", () => {
    for (const n of [2, 4, 5]) expect(["APROVADA", "COMUNICADA"], `evento ${n}`).toContain(statusDe(n));
    expect(statusDe(2)).toBe("COMUNICADA");
    expect(statusDe(3)).toBe("COMUNICADA");
    expect(statusDe(14)).toBe("RASCUNHO");
    expect(["RASCUNHO", "AGUARDANDO_APROVACAO", "DEVOLVIDA"]).toContain(statusDe(10));
    expect(["RASCUNHO", "AGUARDANDO_APROVACAO", "DEVOLVIDA"]).toContain(statusDe(12));
    for (const item of plano.eventosAlterados) {
      const aprovada = item.depois.status_escala === "APROVADA" || item.depois.status_escala === "COMUNICADA";
      expect(item.depois.aprovado_em !== null).toBe(aprovada);
      expect(item.antes).toEqual({ status_escala: "SEM_ESCALA", aprovado_em: null, aprovado_por: null });
    }
    for (const trilha of plano.trilhas) expect(trilha.aprovada_em !== null).toBe(trilha.status === "APROVADA");
    expect(doEvento(plano.trilhas, 3)).toHaveLength(0);
    expect(doEvento(plano.trilhas, 10).map((trilha) => trilha.tipo)).toEqual(["COM_VOO"]);
    expect(doEvento(plano.trilhas, 5).map((trilha) => trilha.status)).toEqual(["APROVADA", "APROVADA"]);
  });

  it("evento feito tem todas as copies enviadas; evento por vir tem parte por enviar", () => {
    const enviadasDe = (n: number) => {
      const convocacoes = new Set(convocacoesDe(n).map((c) => c.id));
      return plano.mensagens.filter((m) => convocacoes.has(m.convocacao_id as string) && m.status === "ENVIADA");
    };
    expect(enviadasDe(5)).toHaveLength(convocacoesDe(5).filter((c) => c.status === "ACEITA").length);
    const ativasDoOito = convocacoesDe(8).filter((c) => c.status === "ACEITA").length;
    expect(enviadasDe(8).length).toBeGreaterThan(0);
    expect(enviadasDe(8).length).toBeLessThan(ativasDoOito);
    expect(enviadasDe(10)).toHaveLength(0);
    expect(plano.mensagens.filter((m) => m.status === "ENVIADA").every((m) => m.canal !== null && m.enviada_em !== null && String(m.dados_hash).startsWith("hash-"))).toBe(true);
    expect(plano.mensagens.some((m) => m.status === "DESATUALIZADA")).toBe(true);
    expect(montarPlano(entrada({ copiar: null })).mensagens).toHaveLength(0);
  });

  it("quem vem de outro estado vai de avião: pedido depois da aprovação, voo previsto antes", () => {
    const pessoa = new Map(PESSOAS.map((p) => [p.id, p]));
    for (const c of plano.convocacoes.filter((item) => item.deslocamento === "VOO")) expect(pessoa.get(c.pessoa_id as string)!.uf).not.toBe("SP");
    const voos = plano.pedidos.filter((p) => p.tipo === "VOO");
    expect(voos.length).toBeGreaterThan(10);
    expect(doEvento(voos, 11).length).toBeGreaterThan(0); // pedido feito para voo daqui a quase 3 meses
    expect(doEvento(voos, 11).some((p) => p.situacao === "PEDIDO")).toBe(true);
    expect(doEvento(voos, 5).every((p) => p.situacao === "EMITIDO")).toBe(true);
    expect(doEvento(plano.voosPrevistos, 12).length).toBeGreaterThan(0);
    expect(doEvento(voos, 12)).toHaveLength(0);
    expect(doEvento(voos, 3)).toHaveLength(0);
    const referencias = plano.pedidos.map((p) => p.referencia as string);
    expect(referencias.every((referencia) => /^SDC-9[0-9]{5}$/.test(referencia))).toBe(true);
    expect(new Set(referencias).size).toBe(referencias.length);
    const chaves = voos.map((p) => `${p.evento_id}:${p.pessoa_id}`);
    expect(new Set(chaves).size).toBe(chaves.length);
    for (const p of plano.pedidos) {
      expect(p.emitido_em !== null, "emitido").toBe(p.situacao !== "PEDIDO");
      if (p.aprovado_em !== null) expect(p.situacao === "EMITIDO" && p.valor_centavos !== null).toBe(true);
      if (p.andamento !== null) expect(p.situacao === "PEDIDO" && p.andamento_em !== null).toBe(true);
      expect(p.andamento_motivo !== null).toBe(p.andamento === "IMPEDIDO");
      if (p.data_compra !== null) expect(String(p.data_compra) >= String(p.data_solicitacao)).toBe(true);
    }
    expect(plano.trechos).toHaveLength(voos.length * 2);
    for (const t of plano.trechos) {
      if (t.numero_voo !== null) expect(String(t.numero_voo)).toMatch(/^[A-Z0-9]{2}[0-9]{1,4}$/);
      if (t.localizador !== null) expect(String(t.localizador)).toMatch(/^[A-Z0-9]{5,8}$/);
      if (t.origem_iata !== null) expect(t.origem_iata).not.toBe(t.destino_iata);
      if (t.partida_em !== null) expect(String(t.chegada_em) > String(t.partida_em)).toBe(true);
    }
  });

  it("hotel fictício só onde há reserva, com quartos de dois por sexo", () => {
    expect(plano.hospedagens.length).toBeGreaterThan(0);
    expect(plano.locais.every((local) => local.tipo === "HOTEL" && local.origem === "EVENTOS" && String(local.nome).startsWith("Hotel Demonstração"))).toBe(true);
    const locais = new Set(plano.locais.map((local) => local.id));
    for (const hospedagem of plano.hospedagens) {
      if (hospedagem.local_id !== null) expect(locais.has(hospedagem.local_id as string)).toBe(true);
      expect(String(hospedagem.check_out) > String(hospedagem.check_in)).toBe(true);
      const pedido = plano.pedidos.find((p) => p.id === hospedagem.pedido_id)!;
      expect(pedido.tipo).toBe("HOSPEDAGEM");
      expect(pedido.pessoa_id).toBeNull();
      expect(pedido.situacao === "EMITIDO").toBe(hospedagem.local_id !== null);
    }
    const sexoDaPessoa = new Map(PESSOAS.map((p) => [p.id, p.sexo]));
    const quarto = new Map(plano.quartos.map((q) => [q.id as string, q]));
    const porQuarto = new Map<string, number>();
    for (const ocupante of plano.ocupantes) {
      porQuarto.set(ocupante.quarto_id as string, (porQuarto.get(ocupante.quarto_id as string) ?? 0) + 1);
      expect(quarto.get(ocupante.quarto_id as string)!.sexo).toBe(sexoDaPessoa.get(ocupante.pessoa_id as string));
    }
    expect(Math.max(...porQuarto.values())).toBeLessThanOrEqual(2);
    const ocupantes = plano.ocupantes.map((o) => `${o.evento_id}:${o.pessoa_id}`);
    expect(new Set(ocupantes).size).toBe(ocupantes.length);
    expect(montarPlano(entrada({ eventos: EVENTOS.map((e) => ({ ...e, semHospedagem: true })) })).hospedagens).toHaveLength(0);
  });

  it("evento marcado sem voo não tem trilha com voo, pedido de voo nem gente de fora", () => {
    const semVoo = montarPlano(entrada({ eventos: EVENTOS.map((e) => ({ ...e, semVoo: true })) }));
    expect(semVoo.trilhas.some((trilha) => trilha.tipo === "COM_VOO")).toBe(false);
    expect(semVoo.pedidos.some((p) => p.tipo === "VOO")).toBe(false);
    expect(semVoo.voosPrevistos).toHaveLength(0);
    expect(semVoo.convocacoes.some((c) => c.deslocamento === "VOO")).toBe(false);
  });

  it("carona tem motorista de carro próprio no mesmo evento", () => {
    expect(plano.caronas.length).toBeGreaterThan(0);
    const caronas = new Map(plano.caronas.map((carona) => [carona.id as string, carona]));
    for (const c of plano.convocacoes) {
      expect(c.carona_id !== null).toBe(c.deslocamento === "CARONA");
      if (c.carona_id === null) continue;
      const carona = caronas.get(c.carona_id as string)!;
      expect(carona.evento_id).toBe(escalaDoEvento.get(c.escala_id as string));
      expect(plano.convocacoes.some((m) => m.pessoa_id === carona.motorista_pessoa_id && m.deslocamento === "CARRO_PROPRIO" && escalaDoEvento.get(m.escala_id as string) === carona.evento_id)).toBe(true);
    }
  });

  it("usa as vagas que já existem e confirma o número delas quando a escala saiu da montagem", () => {
    const escalas = [
      { id: id("c0", 1), eventoId: id("e0", 5), funcaoId: FUNCOES[1]!.id, vagas: 4, horaInicio: "09:00", confirmadaEm: null, confirmadaPor: null },
      { id: id("c0", 2), eventoId: id("e0", 13), funcaoId: FUNCOES[1]!.id, vagas: 4, horaInicio: "09:00", confirmadaEm: null, confirmadaPor: null },
    ];
    const comRegra = montarPlano(entrada({ escalas }));
    expect(doEvento(comRegra.escalas, 5)).toHaveLength(0);
    expect(comRegra.convocacoes.filter((c) => c.escala_id === id("c0", 1) && c.status === "ACEITA")).toHaveLength(4);
    expect(comRegra.escalasConfirmadas.map((item) => item.id)).toEqual([id("c0", 1)]);
    expect(comRegra.escalasConfirmadas[0]!.antes).toEqual({ confirmada_em: null, confirmada_por: null });
    expect(comRegra.escalasConfirmadas[0]!.depois.confirmada_em).not.toBeNull();
  });

  it("disponibilidade: uma enquete por mês, com a equipe respondendo que pode", () => {
    expect(plano.enquetes.map((enquete) => enquete.titulo)).toContain("Disponibilidade de maio de 2027");
    expect(plano.enquetes.some((enquete) => String(enquete.titulo).includes("dezembro de 2027"))).toBe(false);
    const maio = plano.enquetes.find((enquete) => enquete.titulo === "Disponibilidade de maio de 2027")!;
    expect(plano.enquetesEvento.filter((item) => item.enquete_id === maio.id).map((item) => item.evento_id)).toEqual([id("e0", 5)]);
    const respostas = plano.disponibilidades.filter((d) => d.evento_id === id("e0", 5));
    const equipe = new Set(convocacoesDe(5).filter((c) => c.status === "ACEITA").map((c) => c.pessoa_id));
    expect(respostas.filter((d) => equipe.has(d.pessoa_id as string)).every((d) => d.disponivel === true)).toBe(true);
    expect(respostas.length).toBeGreaterThan(equipe.size);
    const chaves = plano.disponibilidades.map((d) => `${d.evento_id}:${d.pessoa_id}`);
    expect(new Set(chaves).size).toBe(chaves.length);
  });

  it("custos: só de evento que já aconteceu, com auditoria e pagamento conforme a idade", () => {
    expect(plano.solicitacoes.length).toBeGreaterThan(10);
    const comCusto = new Set(plano.solicitacoes.map((linha) => linha.evento_id));
    expect(comCusto).toEqual(new Set([2, 3, 4, 5, 6].map((n) => id("e0", n))));
    const protocolos = plano.solicitacoes.map((linha) => linha.protocolo as string);
    expect(protocolos.every((protocolo) => /^STF-[0-9]{6}-9[0-9]{4}$/.test(protocolo))).toBe(true);
    expect(new Set(protocolos).size).toBe(protocolos.length);
    const chaves = plano.solicitacoes.map((linha) => `${linha.evento_id}:${linha.pessoa_id}`);
    expect(new Set(chaves).size).toBe(chaves.length);
    for (const linha of plano.solicitacoes) {
      const itens = plano.itensDeCusto.filter((item) => item.solicitacao_id === linha.id).reduce((soma, item) => soma + Number(item.quantidade) * Number(item.valor_centavos), 0);
      const viagens = plano.deslocamentos.filter((item) => item.solicitacao_id === linha.id).reduce((soma, item) => soma + Number(item.total_centavos), 0);
      expect(linha.total_centavos).toBe(itens + viagens);
      expect(linha.pago_em !== null).toBe(linha.status_financeiro === "PAGO");
      expect(linha.auditado_em !== null).toBe(linha.status_auditoria !== "PENDENTE");
      if (linha.status_auditoria === "REPROVADO") expect(linha.parecer).not.toBeNull();
      if (linha.status_auditoria !== "APROVADO") expect(linha.status_financeiro).toBe("AGUARDANDO_AUDITORIA");
    }
    expect(new Set(plano.solicitacoes.map((linha) => linha.status_auditoria))).toEqual(new Set(["PENDENTE", "APROVADO", "REPROVADO"]));
    expect(plano.solicitacoes.some((linha) => linha.status_financeiro === "PAGO")).toBe(true);
    const deCarro = new Set(plano.convocacoes.filter((c) => c.deslocamento === "CARRO_PROPRIO").map((c) => c.id));
    expect(plano.deslocamentos.length).toBeGreaterThan(0);
    for (const viagem of plano.deslocamentos) {
      const solicitacao = plano.solicitacoes.find((linha) => linha.id === viagem.solicitacao_id)!;
      expect(deCarro.has(solicitacao.convocacao_id as string)).toBe(true);
    }
    expect(montarPlano(entrada({ custear: null })).solicitacoes).toHaveLength(0);
  });

  it("nenhum carimbo passa da data de hoje nem fica antes do começo do histórico", () => {
    const piso = PISO_DO_HISTORICO.toISOString();
    const teto = HOJE.toISOString();
    const carimbos = ["criado_em", "convidada_em", "respondida_em", "enviada_em", "aprovada_em", "solicitado_em", "emitido_em", "aprovado_em", "andamento_em", "respondido_em"];
    const linhas = [plano.convocacoes, plano.trilhas, plano.mensagens, plano.pedidos, plano.hospedagens, plano.enquetes, plano.disponibilidades, plano.escalas].flat();
    for (const linha of linhas) {
      for (const coluna of carimbos) {
        const valor = linha[coluna];
        if (typeof valor !== "string") continue;
        expect(valor >= piso && valor <= teto, `${coluna}=${valor}`).toBe(true);
      }
    }
    for (const item of [...plano.eventosAlterados, ...plano.escalasConfirmadas]) {
      const valor = item.depois.aprovado_em ?? item.depois.confirmada_em;
      if (typeof valor === "string") expect(valor <= teto).toBe(true);
    }
  });

  it("os ids são UUIDv5 e não levam prefixo de demonstração em coluna de negócio", () => {
    const ids = [plano.locais, plano.escalas, plano.caronas, plano.convocacoes, plano.trilhas, plano.mensagens, plano.pedidos, plano.trechos, plano.hospedagens, plano.quartos, plano.enquetes].flat().map((linha) => linha.id as string);
    expect(ids.every((valor) => valor[14] === "5")).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(plano.escalas[0]!.id).toBe(idDemo(`escala:${plano.escalas[0]!.evento_id}:${FUNCOES.find((funcao) => funcao.id === plano.escalas[0]!.funcao_id)!.codigo}`));
    expect(JSON.stringify(plano)).not.toMatch(/DEMO_/);
  });
});
