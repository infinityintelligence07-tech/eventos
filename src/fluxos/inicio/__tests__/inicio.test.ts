import { describe, expect, it } from "vitest";

import type { LinhaDaFila } from "@/fluxos/_base";

import { carregarResumos, type ItemDoInicio, montarInicio, pendenciasPorArea, type ResumoDaOrigem } from "..";

const HOJE = "2026-11-30";

const item = (chave: string, quantidade: number, extra: Partial<ItemDoInicio> = {}): ItemDoInicio => ({ chave, titulo: chave, quantidade, href: `/${chave}`, exemplos: [], ...extra });

const linha = (chave: string, vence: string | null, extra: Partial<LinhaDaFila> = {}): LinhaDaFila => ({
  chave,
  titulo: chave,
  detalhe: "",
  href: `/${chave}`,
  acao: "Abrir",
  vence,
  ...extra,
});

const resumo = (origem: ResumoDaOrigem["origem"], itens: ItemDoInicio[]): ResumoDaOrigem => ({ origem, nome: origem, ok: true, itens });

describe("Início", () => {
  it("uma origem que falha vira aviso na fila e não derruba as outras", async () => {
    const resumos = await carregarResumos(new Date("2026-10-28T12:00:00Z"), [
      { origem: "escalas", nome: "Escalas", carregar: async () => [item("trilhas-a-enviar", 3, { fila: [] }), item("trilhas-a-aprovar", 1, { fila: [] })] },
      {
        origem: "comunicacao",
        nome: "Comunicação",
        carregar: async () => {
          throw new Error("banco fora");
        },
      },
      { origem: "custos", nome: "Custos", carregar: async () => [item("custos-para-auditar", 0, { fila: [] })] },
    ]);
    const inicio = montarInicio(resumos, HOJE);

    expect(inicio.fila.falhas).toEqual([{ origem: "comunicacao", nome: "Comunicação" }]);
    expect(inicio.numeros.map((numero) => [numero.rotulo, numero.valor])).toEqual([
      ["Escalas a enviar", 3],
      ["Aguardando aprovação", 1],
      ["Copys para reenviar", null],
      ["Com a agência", null],
    ]);
    expect(inicio.tudoEmDia).toBe(false);
  });

  it("agrupa por prazo: crítico e o que vence hoje em Hoje, até 6 dias em Esta semana, o resto e o sem prazo depois", () => {
    const { fila } = montarInicio(
      [
        resumo("escalas", [
          item("trilhas-a-enviar", 3, {
            fila: [linha("em-11-dias", "2026-12-11"), linha("em-4-dias", "2026-12-04"), linha("em-6-dias", "2026-12-06")],
          }),
        ]),
        resumo("logistica", [item("voos-a-pedir", 2, { fila: [linha("voo-no-prazo", "2026-12-14"), linha("voo-atrasado", "2026-11-30", { urgencia: "critica", etiqueta: "Atrasado" })] })]),
        resumo("comunicacao", [item("comunicacao-desatualizadas", 1, { fila: [linha("copy", "2026-11-26", { urgencia: "agora", etiqueta: "Reenviar" })] })]),
        resumo("disponibilidade", [item("disponibilidade.enquetes-fechando", 4, { fila: [linha("enquetes", HOJE, { quantidade: 4 })] })]),
        resumo("eventos", [item("eventos-sem-codigo", 1, { fila: [linha("sem-codigo", null, { etiqueta: "Sincronização" })] })]),
      ],
      HOJE,
    );

    expect(fila.grupos.map((grupo) => [grupo.grupo, grupo.linhas.map((pendencia) => pendencia.chave)])).toEqual([
      ["hoje", ["voo-atrasado", "enquetes", "copy"]],
      ["semana", ["em-4-dias", "em-6-dias"]],
      ["depois", ["em-11-dias", "voo-no-prazo", "sem-codigo"]],
    ]);
    const porChave = new Map(fila.grupos.flatMap((grupo) => grupo.linhas).map((pendencia) => [pendencia.chave, pendencia]));
    expect([porChave.get("voo-atrasado")!.tom, porChave.get("enquetes")!.tom, porChave.get("copy")!.tom, porChave.get("em-4-dias")!.tom, porChave.get("em-11-dias")!.tom]).toEqual([
      "perigo",
      "perigo",
      "atencao",
      "atencao",
      "neutro",
    ]);
    expect([porChave.get("enquetes")!.etiqueta, porChave.get("em-4-dias")!.etiqueta, porChave.get("copy")!.etiqueta, porChave.get("sem-codigo")!.etiqueta]).toEqual([
      "Hoje",
      "Em 4 dias",
      "Reenviar",
      "Sincronização",
    ]);
    // Uma linha pode valer várias pendências (as 4 enquetes que fecham no mesmo dia).
    expect(fila.total).toBe(11);
    expect(fila.areas).toEqual([
      { area: "escalas", rotulo: "Escalas", quantidade: 3 },
      { area: "disponibilidade", rotulo: "Disponibilidade", quantidade: 4 },
      { area: "voos", rotulo: "Voos", quantidade: 2 },
      { area: "copys", rotulo: "Copys", quantidade: 1 },
      { area: "sincronizacao", rotulo: "Sincronização", quantidade: 1 },
    ]);
    expect(pendenciasPorArea(fila)).toEqual({ escalas: 3, disponibilidade: 4, voos: 2, copys: 1, sincronizacao: 1 });
  });

  it("evento sem código aparece uma vez, como pendência de cadastro: as trilhas dele saem da fila e da conta", () => {
    const { fila, numeros } = montarInicio(
      [
        resumo("escalas", [
          item("trilhas-a-enviar", 3, {
            fila: [
              linha("liberty-sem-voo", "2026-01-01", { eventoId: "liberty", urgencia: "critica", tom: "perigo" }),
              linha("liberty-com-voo", "2026-01-01", { eventoId: "liberty", urgencia: "critica", tom: "perigo" }),
              linha("asm-sem-voo", "2026-12-04", { eventoId: "asm", titulo: "ASM_AM_237", tom: "neutro" }),
            ],
          }),
        ]),
        resumo("eventos", [item("eventos-sem-codigo", 1, { fila: [linha("sem-codigo-liberty", null, { eventoId: "liberty", detalhe: "Sem código no IAM Control" })] })]),
      ],
      HOJE,
    );
    const linhas = fila.grupos.flatMap((grupo) => grupo.linhas);

    expect(linhas.map((pendencia) => pendencia.chave)).toEqual(["asm-sem-voo", "sem-codigo-liberty"]);
    expect(linhas[1]!.detalhe).toBe("Sem código no IAM Control · escala a montar");
    expect(numeros[0]).toMatchObject({ rotulo: "Escalas a enviar", valor: 1, contexto: "No prazo", tom: "neutro" });
    expect(fila.total).toBe(2);
  });

  it("escala de avião pendente e 'sem pedido de voo' são a mesma pendência: fica só a linha da trilha, com o prazo dela", () => {
    const { fila } = montarInicio(
      [
        resumo("escalas", [
          item("trilhas-a-enviar", 2, {
            fila: [
              linha("poa-com-voo", "2026-12-03", { eventoId: "poa", trilha: { tipo: "COM_VOO", etapa: "criar" }, tom: "neutro" }),
              linha("vix-sem-voo", "2026-12-03", { eventoId: "vix", trilha: { tipo: "SEM_VOO", etapa: "enviar" }, tom: "neutro" }),
            ],
          }),
          item("trilhas-a-aprovar", 1, { fila: [linha("gyn-com-voo", "2026-12-05", { eventoId: "gyn", trilha: { tipo: "COM_VOO", etapa: "aprovar" }, tom: "neutro" })] }),
        ]),
        resumo("logistica", [
          item("voos-a-pedir", 4, {
            fila: [
              linha("voo-poa", "2026-12-20", { eventoId: "poa" }),
              linha("voo-gyn", "2026-12-20", { eventoId: "gyn" }),
              // A trilha do VIX que está pendente é a sem voo, e a Masterclass não tem trilha: os dois continuam na fila.
              linha("voo-vix", "2026-12-20", { eventoId: "vix" }),
              linha("voo-masterclass", "2026-12-20", { eventoId: "mc" }),
            ],
          }),
        ]),
      ],
      HOJE,
    );
    expect(fila.grupos.flatMap((grupo) => grupo.linhas).map((pendencia) => pendencia.chave)).toEqual(["poa-com-voo", "vix-sem-voo", "gyn-com-voo", "voo-masterclass", "voo-vix"]);
    expect(fila.areas).toEqual([
      { area: "escalas", rotulo: "Escalas", quantidade: 3 },
      { area: "voos", rotulo: "Voos", quantidade: 2 },
    ]);
  });

  it("números: zero vira 'Em dia'; trilhas pelo prazo de cada uma; copys somam as duas situações; a agência só pede atenção com impedimento", () => {
    const { numeros } = montarInicio(
      [
        resumo("escalas", [
          item("trilhas-a-enviar", 4, {
            fila: [
              linha("a", "2026-11-27", { urgencia: "critica", tom: "perigo" }),
              linha("b", "2026-11-24", { urgencia: "critica", tom: "perigo" }),
              // O dia do prazo ainda não é atraso: é atenção, mesmo caindo no grupo de hoje.
              linha("c", HOJE, { tom: "atencao" }),
              linha("d", "2026-12-03", { tom: "neutro" }),
            ],
          }),
          item("trilhas-a-aprovar", 0, { fila: [] }),
        ]),
        resumo("comunicacao", [item("comunicacao-falta-dado", 2, { fila: [] }), item("comunicacao-desatualizadas", 1, { fila: [] })]),
        resumo("logistica", [item("pedidos-com-a-agencia", 15, { semCartao: true }), item("pedidos-com-impedimento", 2, { fila: [linha("i1", null, { urgencia: "agora" }), linha("i2", null, { urgencia: "agora" })] })]),
      ],
      HOJE,
    );
    expect(numeros.map((numero) => [numero.chave, numero.valor, numero.contexto, numero.tom])).toEqual([
      ["enviar", 4, "2 atrasadas · 1 em atenção", "perigo"],
      ["aprovacao", 0, "Em dia", "sucesso"],
      ["copys", 3, "1 desatualizada · 2 com falta de dado", "atencao"],
      ["agencia", 15, "2 com impedimento", "atencao"],
    ]);
    expect(numeros.map((numero) => numero.href)).toEqual(["/dashboard/operacional", "/escalas/aprovacao", "/comunicacao", "/dashboard/agencia"]);

    const semImpedimento = montarInicio([resumo("logistica", [item("pedidos-com-a-agencia", 0, { semCartao: true }), item("pedidos-com-impedimento", 0, { fila: [] })])], HOJE).numeros[3];
    expect(semImpedimento).toMatchObject({ valor: 0, contexto: "Nenhum pedido aberto", tom: "sucesso" });
  });

  it("'Liberam em breve' não é pendência: fica fora da fila, dos números e do 'tudo em dia'", () => {
    const agenda = [{ dia: "2026-12-12", rotulo: "CONF_AM_60", detalhe: "Com voo · em 12 dias", href: "/eventos/e1/escala" }];
    const inicio = montarInicio([resumo("escalas", [item("trilhas-a-enviar", 0, { fila: [] }), item("trilhas-liberam-em-breve", 0, { semCartao: true, agenda })])], HOJE);
    expect(inicio.liberamEmBreve).toEqual(agenda);
    expect(inicio.fila.total).toBe(0);
    expect(inicio.tudoEmDia).toBe(true);
    expect(montarInicio([], HOJE).liberamEmBreve).toBeNull();
  });

  it("'Em dia' lista o que está zerado; item com pendência e sem linhas próprias vira uma linha genérica", () => {
    const { fila, tudoEmDia } = montarInicio(
      [
        resumo("custos", [item("custos-para-auditar", 0, { titulo: "Custos para auditar", fila: [] }), item("custos-criticos", 0, { titulo: "Custos com alerta crítico", fila: [] })]),
        resumo("escalas", [
          item("trilhas-a-aprovar", 0, { fila: [] }),
          item("trilhas-liberam-em-breve", 0, { semCartao: true, agenda: [] }),
          item("escalas-a-montar-masterclass", 33, { fila: [], datas: [] }),
          item("chave-nova", 2, { titulo: "Coisa nova", exemplos: [{ rotulo: "A", href: "/a" }, { rotulo: "B", href: "/b" }] }),
        ]),
      ],
      HOJE,
    );
    expect(fila.emDia.map((area) => area.titulo)).toEqual(["Custos para auditar", "Custos com alerta crítico", "Aprovação das escalas"]);
    expect(fila.grupos).toEqual([
      { grupo: "depois", linhas: [expect.objectContaining({ chave: "chave-nova", titulo: "Coisa nova", detalhe: "A, B", quantidade: 2, area: "outras", etiqueta: "Sem prazo", tom: "neutro" })] },
    ]);
    expect(tudoEmDia).toBe(false);
  });

  it("Masterclasses a concluir por semana: esta (hoje + 6 dias), a seguinte e o resto", () => {
    const datas = ["2026-11-30", "2026-12-01", "2026-12-06", "2026-12-07", "2026-12-13", "2026-12-14", "2026-12-28"];
    const { masterclasses } = montarInicio([resumo("escalas", [item("escalas-a-montar-masterclass", datas.length, { href: "/escalas?tipo=MC", fila: [], datas })])], HOJE);
    expect(masterclasses).toEqual({
      total: 7,
      href: "/escalas?tipo=MC",
      periodos: [
        { rotulo: "Esta semana", quantidade: 3 },
        { rotulo: "07/12 a 13/12", quantidade: 2 },
        { rotulo: "Depois", quantidade: 2 },
      ],
    });
    expect(montarInicio([], HOJE).masterclasses).toBeNull();
  });
});
