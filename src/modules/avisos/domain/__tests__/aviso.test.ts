import { describe, expect, it } from "vitest";

import {
  audienciasDoLeitor,
  AUDIENCIA_DO_TIPO,
  avisoDeDataAlterada,
  avisoDeEventoCancelado,
  avisoDeImpedimento,
  avisoDePedidoAlterado,
  avisoDePedidoCancelado,
  avisoDePedidosParaRevisar,
  avisoDeTrilhaReaberta,
  avisoDePedidosLiberados,
  avisoDeTrilhaAprovada,
  avisoDeTrilhaEnviada,
  avisoDeTrilhaNaoAprovada,
  avisosDoDia,
  CATALOGO_DE_AVISOS,
  chaveDaConfiguracao,
  tiposDesligados,
  type TrilhaParaAviso,
} from "../aviso";

const HOJE = "2026-12-01";
const evento = { id: "e1", codigo: "IPR_POA_36", nome: "Imersão 36" };
const instante = new Date("2026-12-01T15:00:00Z");

const trilha = (extra: Partial<TrilhaParaAviso> = {}): TrilhaParaAviso => ({
  evento: { ...evento, vagas: 23, preenchidas: 4 },
  tipo: "COM_VOO",
  estado: "EM_PREENCHIMENTO",
  pessoas: 2,
  voosFaltando: 1,
  marcos: { liberacao: "2026-11-01", envio: "2026-12-03", aprovacao: "2026-12-08" },
  pendencia: { etapa: "ENVIO", prazo: "2026-12-03", dias: 2 },
  ...extra,
});

describe("avisos do dia", () => {
  it("cada prazo tem três lembretes: faltando os dias de atenção, no dia e no dia seguinte; fora disso, nada", () => {
    const doDia = (dias: number, prazo: string) => avisosDoDia([trilha({ pendencia: { etapa: "ENVIO", prazo, dias } })], { hoje: HOJE, diasDeAtencao: 2 });
    expect(doDia(5, "2026-12-06")).toEqual([]);
    expect(doDia(1, "2026-12-02")).toEqual([]);
    expect(doDia(-2, "2026-11-29")).toEqual([]);
    expect(doDia(2, "2026-12-03")).toEqual([
      {
        tipo: "PRAZO_DE_ENVIO",
        audiencia: "TIME",
        eventoId: "e1",
        titulo: "Vence em 2 dias · IPR_POA_36 · trilha com voo",
        detalhe: "Prazo de envio: 03/12. Falta o voo de 1 pessoa.",
        href: "/eventos/e1/escala",
        chave: "prazo:e1:COM_VOO:ENVIO:2026-12-03:ATENCAO",
      },
    ]);
    expect(doDia(0, "2026-12-01")[0]).toMatchObject({ titulo: "Vence hoje · IPR_POA_36 · trilha com voo", detalhe: "Envie para aprovação até o fim do dia. Falta o voo de 1 pessoa.", chave: "prazo:e1:COM_VOO:ENVIO:2026-12-01:HOJE" });
    expect(doDia(-1, "2026-11-30")[0]).toMatchObject({ titulo: "Envio atrasado · IPR_POA_36 · trilha com voo", detalhe: "O prazo era ontem, 30/11. Falta o voo de 1 pessoa.", chave: "prazo:e1:COM_VOO:ENVIO:2026-11-30:VENCIDO" });
  });

  it("o prazo de aprovação vai para a líder e leva para a fila dela", () => {
    const [aviso] = avisosDoDia([trilha({ tipo: "SEM_VOO", estado: "AGUARDANDO_APROVACAO", pendencia: { etapa: "APROVACAO", prazo: "2026-12-02", dias: 1 } })], { hoje: HOJE, diasDeAtencao: 1 });
    expect(aviso).toMatchObject({ tipo: "PRAZO_DE_APROVACAO", audiencia: "LIDER", titulo: "Aprovação vence amanhã · IPR_POA_36 · trilha sem voo", detalhe: "Prazo de aprovação: 02/12.", href: "/escalas/aprovacao" });
  });

  it("a liberação avisa no dia (e no seguinte, se o job não rodou), só para trilha que espera quem monta", () => {
    const liberada = (liberacao: string, estado = "PENDENTE_DE_CRIACAO") =>
      avisosDoDia([trilha({ estado, pessoas: 0, voosFaltando: 0, marcos: { liberacao, envio: "2026-12-06", aprovacao: "2026-12-11" }, pendencia: { etapa: "ENVIO", prazo: "2026-12-06", dias: 5 } })], { hoje: HOJE, diasDeAtencao: 2 });
    expect(liberada("2026-12-01")).toEqual([
      { tipo: "TRILHA_LIBERADA", audiencia: "TIME", eventoId: "e1", titulo: "Liberada · IPR_POA_36 · trilha com voo", detalhe: "A trilha liberou em 01/12. Envie até 06/12.", href: "/eventos/e1/escala", chave: "liberada:e1:COM_VOO:2026-12-01" },
    ]);
    expect(liberada("2026-11-30")).toHaveLength(1);
    // Liberada há mais tempo (o sistema entrou no ar depois): não gera aviso atrasado.
    expect(liberada("2026-11-20")).toEqual([]);
    expect(liberada("2026-12-01", "APROVADA")).toEqual([]);
  });

  it("o complemento diz o que falta em cada trilha", () => {
    const detalhe = (extra: Partial<TrilhaParaAviso>) => avisosDoDia([trilha({ pendencia: { etapa: "ENVIO", prazo: HOJE, dias: 0 }, ...extra })], { hoje: HOJE, diasDeAtencao: 2 })[0]!.detalhe;
    expect(detalhe({ pessoas: 0, voosFaltando: 0 })).toBe("Envie para aprovação até o fim do dia. Ninguém de avião ainda.");
    expect(detalhe({ pessoas: 3, voosFaltando: 0 })).toBe("Envie para aprovação até o fim do dia. 3 pessoas de avião, com o voo preenchido.");
    expect(detalhe({ tipo: "SEM_VOO" })).toBe("Envie para aprovação até o fim do dia. 4 de 23 vagas.");
  });
});

describe("avisos das ações", () => {
  it("enviada vai para a líder; aprovada e não aprovada, para o time; quem fez fica de fora", () => {
    expect(avisoDeTrilhaEnviada({ evento, tipo: "COM_VOO", por: "Juliana", aprovarAte: "2026-12-08", autorUsuarioId: "u1", instante })).toEqual({
      tipo: "TRILHA_ENVIADA",
      audiencia: "LIDER",
      eventoId: "e1",
      titulo: "Para aprovar · IPR_POA_36 · trilha com voo",
      detalhe: "Enviada por Juliana. Aprove até 08/12.",
      href: "/escalas/aprovacao",
      chave: "enviada:e1:COM_VOO:2026-12-01T15:00:00.000Z",
      autorUsuarioId: "u1",
    });
    expect(avisoDeTrilhaAprovada({ evento, tipo: "COM_VOO", por: "Patricia", voosParaAAgencia: 4, autorUsuarioId: "u2", instante })).toMatchObject({ audiencia: "TIME", titulo: "Aprovada · IPR_POA_36 · trilha com voo", detalhe: "Aprovada por Patricia. 4 voos foram para a agência." });
    expect(avisoDeTrilhaAprovada({ evento, tipo: "SEM_VOO", por: "Patricia", voosParaAAgencia: 0, autorUsuarioId: "u2", instante }).detalhe).toBe("Aprovada por Patricia.");
    expect(avisoDeTrilhaNaoAprovada({ evento, tipo: "SEM_VOO", motivo: "Faltam dois líderes.", enviarAte: "2026-11-29", autorUsuarioId: "u2", instante })).toMatchObject({
      audiencia: "TIME",
      titulo: "Não aprovada · IPR_POA_36 · trilha sem voo",
      detalhe: "“Faltam dois líderes.” O prazo de envio continua 29/11.",
      href: "/eventos/e1/escala",
    });
  });

  it("a agência é avisada dos pedidos novos, e o time do impedimento, com o motivo cortado se for longo", () => {
    const comDatas = { ...evento, dataInicio: "2027-01-07", dataFim: "2027-01-09" };
    expect(avisoDePedidosLiberados({ evento: comDatas, oQue: "VOO", quantidade: 4, motivo: "TRILHA_APROVADA", instante })).toMatchObject({
      audiencia: "AGENCIA",
      titulo: "4 voos liberados para compra · IPR_POA_36",
      detalhe: "A trilha com voo foi aprovada. Evento de 07/01 a 09/01.",
      href: "/sdc/voos",
    });
    expect(avisoDePedidosLiberados({ evento: comDatas, oQue: "HOSPEDAGEM", quantidade: 1, motivo: "PEDIDO_DO_TIME", instante })).toMatchObject({ titulo: "1 hospedagem liberada para reserva · IPR_POA_36", href: "/sdc/hospedagem" });
    const impedimento = avisoDeImpedimento({ pedido: { id: "p1", referencia: "SDC-000003", tipo: "VOO", pessoaNome: "Diego Santana" }, evento, motivo: "x".repeat(400), autorUsuarioId: null, instante });
    expect(impedimento).toMatchObject({ audiencia: "TIME_E_LIDER", titulo: "Impedimento na agência · SDC-000003", href: "/logistica/voos?evento=e1&ref=SDC-000003" });
    expect(impedimento.detalhe.length).toBeLessThan(330);
    expect(impedimento.detalhe.endsWith("…”")).toBe(true);
  });
});

describe("quem recebe e o que está ligado", () => {
  it("cada perfil vê os públicos dele; a agência, só o dela", () => {
    expect(audienciasDoLeitor({ usuarioId: "u", perfis: ["EVENTOS_TIME"] })).toEqual(["TIME", "TIME_E_LIDER"]);
    expect(audienciasDoLeitor({ usuarioId: "u", perfis: ["EVENTOS_LIDER"] })).toEqual(["LIDER", "TIME_E_LIDER"]);
    expect(audienciasDoLeitor({ usuarioId: "u", perfis: ["EVENTOS_TIME", "EVENTOS_LIDER"] })).toEqual(["TIME", "TIME_E_LIDER", "LIDER"]);
    expect(audienciasDoLeitor({ usuarioId: "u", perfis: [] })).toEqual([]);
    expect(audienciasDoLeitor({ acessoSdcId: "s" })).toEqual(["AGENCIA"]);
  });

  it("tudo ligado por padrão; só o valor 'nao' desliga", () => {
    expect(tiposDesligados(new Map())).toEqual(new Set());
    expect(tiposDesligados(new Map([[chaveDaConfiguracao("EVENTO_CONCLUIDO"), "nao"], [chaveDaConfiguracao("IMPEDIMENTO"), null], ["aviso_qualquer", "nao"]]))).toEqual(new Set(["EVENTO_CONCLUIDO"]));
    expect(chaveDaConfiguracao("PRAZO_DE_ENVIO")).toBe("aviso_prazo_de_envio");
    expect(CATALOGO_DE_AVISOS.find((item) => item.tipo === "TRILHA_ENVIADA")).toMatchObject({ nome: "Trilha enviada para aprovação", quem: "A líder" });
  });
});

describe("avisos das exceções (fase 6)", () => {
  const pedido = { id: "p1", referencia: "SDC-0042", tipo: "VOO" as const, pessoaNome: "Vera Voa" };

  it("trilha reaberta: para o time, com o motivo e quem reabriu", () => {
    const aviso = avisoDeTrilhaReaberta({ evento, tipo: "COM_VOO", motivo: "Trocar a Vera pelo Tito.", por: "Patricia", enviarAte: "2026-12-03", autorUsuarioId: "u1", instante });
    expect(aviso).toMatchObject({
      tipo: "TRILHA_REABERTA",
      audiencia: "TIME",
      titulo: "Reaberta · IPR_POA_36 · trilha com voo",
      detalhe: "“Trocar a Vera pelo Tito.” Reaberta por Patricia. O prazo de envio continua 03/12.",
      href: "/eventos/e1/escala",
      autorUsuarioId: "u1",
    });
  });

  it("pedidos para revisar: um pedido leva a referência; vários, a quantidade; nenhum, nada", () => {
    const base = { evento, porque: "Saiu da escala", detalhe: null, autorUsuarioId: null, chave: "revisar:x" };
    expect(avisoDePedidosParaRevisar({ ...base, referencias: [] })).toBeNull();
    expect(avisoDePedidosParaRevisar({ ...base, referencias: ["SDC-0042"], pessoaNome: "Vera Voa" })).toMatchObject({
      audiencia: "TIME",
      titulo: "Revisar SDC-0042 · IPR_POA_36",
      detalhe: "Vera Voa · Saiu da escala. Nada foi cancelado: decida entre alterar, cancelar ou manter.",
      href: "/logistica/voos",
      autorUsuarioId: null,
    });
    expect(avisoDePedidosParaRevisar({ ...base, referencias: ["SDC-0042", "SDC-0043"], porque: "A data do evento mudou", detalhe: "Era de 07/01 a 09/01, agora é de 14/01 a 16/01." })).toMatchObject({
      titulo: "Revisar 2 pedidos · IPR_POA_36",
      detalhe: "A data do evento mudou. Era de 07/01 a 09/01, agora é de 14/01 a 16/01. Nada foi cancelado: decida entre alterar, cancelar ou manter.",
    });
  });

  it("data alterada: diz o que mudou e quantos pedidos ficaram para revisar; cada mudança é um aviso", () => {
    const oQueMudou = "Era de 07/01 a 09/01, agora é de 14/01 a 16/01.";
    const semPedidos = avisoDeDataAlterada({ evento, oQueMudou, pedidos: 0, instante });
    expect(semPedidos).toMatchObject({ audiencia: "TIME", titulo: "A data mudou · IPR_POA_36", detalhe: `${oQueMudou} Os prazos das etapas que faltam foram recalculados.`, href: "/eventos/e1" });
    expect(avisoDeDataAlterada({ evento, oQueMudou, pedidos: 1, instante }).detalhe).toBe(`${oQueMudou} Os prazos das etapas que faltam foram recalculados e 1 pedido ficou para revisar.`);
    // A data pode ir e voltar: a chave leva o instante.
    expect(avisoDeDataAlterada({ evento, oQueMudou, pedidos: 0, instante: new Date("2026-12-02T15:00:00Z") }).chave).not.toBe(semPedidos.chave);
  });

  it("evento cancelado: a agência só é avisada quando tem pedido do evento", () => {
    expect(avisoDeEventoCancelado({ evento, pedidos: 0, instante })).toBeNull();
    expect(avisoDeEventoCancelado({ evento, pedidos: 3, instante })).toMatchObject({
      audiencia: "AGENCIA",
      titulo: "Evento cancelado · IPR_POA_36",
      detalhe: "Não compre: 3 pedidos estão em revisão pelo time de eventos.",
      href: "/sdc/voos",
    });
  });

  it("pedido alterado e cancelado: para a agência, sem dado além do que ela já vê no pedido", () => {
    expect(avisoDePedidoAlterado({ pedido, evento, jaComprado: false, instante })).toMatchObject({
      audiencia: "AGENCIA",
      titulo: "Pedido alterado pelo time · SDC-0042",
      detalhe: "Vera Voa · IPR_POA_36. Confira o pedido antes de comprar.",
      href: "/sdc/voos",
    });
    expect(avisoDePedidoAlterado({ pedido, evento, jaComprado: true, instante }).detalhe).toBe("Vera Voa · IPR_POA_36. Confira o pedido e registre a compra de novo.");
    expect(avisoDePedidoCancelado({ pedido: { ...pedido, tipo: "HOSPEDAGEM", pessoaNome: null }, evento, motivo: "O evento mudou de cidade.", jaComprado: true, instante })).toMatchObject({
      audiencia: "AGENCIA",
      titulo: "Pedido cancelado pelo time · SDC-0042",
      detalhe: "Hospedagem · IPR_POA_36. “O evento mudou de cidade.” A compra já estava registrada: combine com o time o que fazer com ela.",
      href: "/sdc/hospedagem",
    });
  });

  it("o público de cada aviso é o do catálogo", () => {
    const avisos = [
      avisoDeTrilhaReaberta({ evento, tipo: "SEM_VOO", motivo: "x", por: "y", enviarAte: "2026-12-03", autorUsuarioId: "u1", instante }),
      avisoDePedidosParaRevisar({ evento, referencias: ["SDC-1"], porque: "x", detalhe: null, autorUsuarioId: null, chave: "k" })!,
      avisoDeDataAlterada({ evento, oQueMudou: "x", pedidos: 0, instante }),
      avisoDeEventoCancelado({ evento, pedidos: 1, instante })!,
      avisoDePedidoAlterado({ pedido, evento, jaComprado: false, instante }),
      avisoDePedidoCancelado({ pedido, evento, motivo: null, jaComprado: false, instante }),
    ];
    for (const aviso of avisos) expect(aviso.audiencia).toBe(AUDIENCIA_DO_TIPO[aviso.tipo]);
  });
});
