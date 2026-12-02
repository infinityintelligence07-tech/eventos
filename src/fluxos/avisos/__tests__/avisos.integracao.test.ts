import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { gerarAvisosDoDia } from "@/jobs/avisos-do-dia";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import * as escalas from "../../escalas";
import { salvarVooPrevisto } from "../../logistica";
import { informarAndamento } from "../../sdc";
import { abrirAviso, carregarAvisos, carregarConfiguracaoDeAvisos, carregarSinoDeAvisos, definirAviso, marcarAvisosComoLidos } from "..";

const estado = vi.hoisted(() => ({ banco: null as BancoDeTeste | null }));

// Os fluxos abrem a transação por @/fluxos/_base; aqui ela vai para o banco descartável do teste.
vi.mock("@/fluxos/_base", async (original) => {
  const base = await original<typeof import("@/fluxos/_base")>();
  return {
    ...base,
    transacao: async (_ator: unknown, trabalho: (tx: never) => Promise<unknown>) => (await import("@/fluxos/_base/banco")).transacaoNoBanco(estado.banco!.db, trabalho as never),
    bancoParaLeitura: async () => estado.banco!.db,
    bancoParaEscrita: async () => estado.banco!.db,
  };
});

// Evento de 10/04 a 12/04/2027. Com voo: libera em 31/12, envia até 05/01 e aprova até 10/01.
describe.skipIf(!TEST_DATABASE_URL)("avisos dentro do sistema", () => {
  let banco: BancoDeTeste;
  let quemMonta: string;
  let colega: string;
  let lider: string;
  let sdc: { acessoSdcId: string; origem: "LOCAL" };
  let eventoId: string;
  let escalaId: string;
  const pessoas: Record<string, string> = {};

  const em = (data: string, usuarioId = quemMonta) => ({ ator: { usuarioId, pessoaId: null, origem: "LOCAL" as const }, agora: new Date(`${data}T15:00:00Z`) });
  const no = (data: string) => new Date(`${data}T09:00:00Z`);
  const um = async (texto: string, params: unknown[] = []) => ((await banco.sql(texto, params)) as Record<string, unknown>[])[0]!;
  const doTime = (usuarioId: string) => ({ usuarioId, perfis: ["EVENTOS_TIME"] });
  const daLider = () => ({ usuarioId: lider, perfis: ["EVENTOS_LIDER"] });
  const daAgencia = () => ({ acessoSdcId: sdc.acessoSdcId });
  const titulos = async (leitor: Parameters<typeof carregarAvisos>[0]) => (await carregarAvisos(leitor, {})).avisos.map((aviso) => aviso.titulo);
  const escrita = (usuarioId: string) => ({ usuarioId, pessoaId: null, origem: "LOCAL" as const });

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    estado.banco = banco;
    quemMonta = (await um(`insert into core.usuario (email, nome_usuario) values ('time@exemplo.test', 'Juliana') returning id`)).id as string;
    colega = (await um(`insert into core.usuario (email, nome_usuario) values ('colega@exemplo.test', 'Colega') returning id`)).id as string;
    lider = (await um(`insert into core.usuario (email, nome_usuario) values ('lider@exemplo.test', 'Patricia') returning id`)).id as string;
    sdc = { acessoSdcId: (await um(`insert into eventos.acesso_sdc (email, nome, criado_por) values ('agencia@exemplo.test', 'Agência (teste)', $1) returning id`, [quemMonta])).id as string, origem: "LOCAL" };
    const tipo = (await um(`select id from eventos.tipo_evento where sigla = 'IPR' and regra_vagas = '{}'::jsonb`)).id as string;
    eventoId = (await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, tipo_evento_id) values ('Imersao avisos', 'IMERSAO_AVISOS', '2027-04-10T12:00:00Z', '2027-04-12T21:00:00Z', 'PLANEJADO', $1) returning id`,
      [tipo],
    )).id as string;
    const staff = (await escalas.carregarMontagem(eventoId))!.funcoes.find((funcao) => funcao.codigo === "STAFF")!.id;
    escalaId = (await escalas.adicionarVagaManual({ eventoId, funcaoId: staff, quantidade: 6 }, em("2026-12-01"))).escalaId;
    for (const nome of ["Vera Voa", "Tito Voa"]) {
      const id = (await um(`insert into core.pessoa (nome_completo) values ($1) returning id`, [nome])).id as string;
      await banco.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [id]);
      pessoas[nome] = id;
      await escalas.porNaVaga({ eventoId, escalaId, pessoaId: id, deAviao: true }, em("2026-12-20"));
    }
  }, 60_000);

  afterAll(async () => {
    await banco?.encerrar();
  });

  it("o job do dia avisa da liberação e dá os três lembretes do prazo, uma vez só cada", async () => {
    expect(await gerarAvisosDoDia(banco.db, no("2026-12-30"))).toMatchObject({ hoje: "2026-12-30", montados: 0, gravados: 0 });
    // 31/12: a trilha com voo libera. 03/01: faltam 2 dias para o envio. 05/01: vence hoje. 06/01: venceu ontem.
    expect(await gerarAvisosDoDia(banco.db, no("2026-12-31"))).toMatchObject({ montados: 1, gravados: 1 });
    // Rodar de novo no mesmo dia (ou no dia seguinte, que ainda conta como "liberou agora") não repete.
    expect(await gerarAvisosDoDia(banco.db, no("2026-12-31"))).toMatchObject({ montados: 1, gravados: 0 });
    expect(await gerarAvisosDoDia(banco.db, no("2027-01-01"))).toMatchObject({ gravados: 0 });
    expect(await gerarAvisosDoDia(banco.db, no("2027-01-02"))).toMatchObject({ montados: 0 });
    for (const dia of ["2027-01-03", "2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"]) await gerarAvisosDoDia(banco.db, no(dia));

    expect(await titulos(doTime(colega))).toEqual([
      "Envio atrasado · IMERSAO_AVISOS · escala de avião",
      "Vence hoje · IMERSAO_AVISOS · escala de avião",
      "Vence em 2 dias · IMERSAO_AVISOS · escala de avião",
      "Liberada · IMERSAO_AVISOS · escala de avião",
    ]);
    const [atrasado] = (await carregarAvisos(doTime(colega), {})).avisos;
    expect(atrasado).toMatchObject({ tipo: "PRAZO_DE_ENVIO", detalhe: "O prazo era ontem, 05/01. Falta o voo de 2 pessoas.", href: `/eventos/${eventoId}/escala`, lido: false });
    // São do time: a líder (sem o perfil do time) e a agência não recebem.
    expect(await titulos(daLider())).toEqual([]);
    expect(await titulos(daAgencia())).toEqual([]);
  });

  it("enviar avisa a líder; não aprovar avisa o time, com o motivo; quem fez a ação não recebe o aviso dela", async () => {
    for (const nome of ["Vera Voa", "Tito Voa"]) {
      await salvarVooPrevisto({ eventoId, pessoaId: pessoas[nome]!, origemCidade: "Manaus (AM)", destinoCidade: "Porto Alegre (RS)", dataIda: "2027-04-09", dataVolta: "2027-04-12" }, em("2027-01-07").ator, em("2027-01-07").agora);
    }
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-07"));
    expect((await carregarAvisos(daLider(), {})).avisos).toEqual([
      expect.objectContaining({ tipo: "TRILHA_ENVIADA", titulo: "Para aprovar · IMERSAO_AVISOS · escala de avião", detalhe: "Enviada por Juliana. Aprove até 10/01.", href: "/escalas/aprovacao" }),
    ]);

    await escalas.devolverTrilha({ eventoId, tipo: "COM_VOO", motivo: "Faltam dois líderes." }, em("2027-01-08", lider));
    const paraOTime = (await carregarAvisos(doTime(colega), {})).avisos[0];
    expect(paraOTime).toMatchObject({ tipo: "TRILHA_NAO_APROVADA", titulo: "Não aprovada · IMERSAO_AVISOS · escala de avião", detalhe: "“Faltam dois líderes.” O prazo de envio continua 05/01." });
    // A líder que também tem o perfil do time não recebe o aviso da própria decisão; os outros do time, sim.
    const liderNoTime = { usuarioId: lider, perfis: ["EVENTOS_TIME", "EVENTOS_LIDER"] };
    expect((await titulos(liderNoTime)).filter((titulo) => titulo.startsWith("Não aprovada"))).toEqual([]);
    expect((await titulos(doTime(quemMonta))).filter((titulo) => titulo.startsWith("Não aprovada"))).toHaveLength(1);
  });

  it("aprovar a escala de avião avisa o time e a agência dos voos liberados", async () => {
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "DEVOLVIDA" }, em("2027-01-09"));
    await escalas.aprovarTrilha({ eventoId, tipo: "COM_VOO" }, em("2027-01-10", lider));

    expect((await carregarAvisos(doTime(colega), {})).avisos[0]).toMatchObject({ tipo: "TRILHA_APROVADA", titulo: "Aprovada · IMERSAO_AVISOS · escala de avião", detalhe: "Aprovada por Patricia. 2 voos foram para a agência." });
    expect((await carregarAvisos(daAgencia(), {})).avisos).toEqual([
      expect.objectContaining({ tipo: "PEDIDOS_LIBERADOS", titulo: "2 voos liberados para compra · IMERSAO_AVISOS", detalhe: "A escala de avião foi aprovada. Evento de 10/04 a 12/04.", href: "/sdc/voos" }),
    ]);
    // Os dois envios (o primeiro e o reenvio) avisaram a líder: são ações diferentes.
    expect((await titulos(daLider())).filter((titulo) => titulo.startsWith("Para aprovar"))).toHaveLength(2);
  });

  it("o impedimento informado pela agência chega ao time e à líder, com o motivo", async () => {
    const [pedido] = (await banco.sql(`select referencia from eventos.pedido_sdc where evento_id = $1 order by referencia`, [eventoId])) as { referencia: string }[];
    await informarAndamento({ referencia: pedido!.referencia, andamento: "EM_ANDAMENTO" }, sdc, no("2027-01-11"));
    await informarAndamento({ referencia: pedido!.referencia, andamento: "IMPEDIDO", motivo: "Sem voo direto no dia 09/04." }, sdc, no("2027-01-12"));
    for (const leitor of [doTime(colega), daLider()]) {
      const [aviso] = (await carregarAvisos(leitor, { tipo: "agencia" })).avisos;
      expect(aviso).toMatchObject({ tipo: "IMPEDIMENTO", titulo: `Impedimento na agência · ${pedido!.referencia}`, href: `/logistica/voos?evento=${eventoId}&ref=${pedido!.referencia}` });
      expect(aviso!.detalhe).toMatch(/^(Vera|Tito) Voa · IMERSAO_AVISOS · “Sem voo direto no dia 09\/04\.”$/);
    }
    // "Estou cuidando" não é aviso; e a agência não recebe o aviso do que ela mesma informou.
    expect(await titulos(daAgencia())).toHaveLength(1);
  });

  it("sino: contagem, abrir marca como lido e leva para a tela; marcar todos; um não enxerga o lido do outro", async () => {
    const antes = await carregarSinoDeAvisos(doTime(colega));
    expect(antes).toMatchObject({ total: 7, naoLidos: 7 });
    expect(antes.avisos).toHaveLength(7);
    const primeiro = antes.avisos[0]!;

    expect(await abrirAviso(doTime(colega), escrita(colega), { avisoId: primeiro.id, agora: no("2027-01-12") })).toBe(primeiro.href);
    expect(await carregarSinoDeAvisos(doTime(colega))).toMatchObject({ total: 7, naoLidos: 6 });
    expect((await carregarAvisos(doTime(colega), { ver: "nao-lidos" })).avisos.map((aviso) => aviso.id)).not.toContain(primeiro.id);
    // Para quem monta, o mesmo aviso continua não lido.
    expect((await carregarAvisos(doTime(quemMonta), {})).avisos.find((aviso) => aviso.id === primeiro.id)).toMatchObject({ lido: false });
    // Aviso de outro público não abre: a agência não lê aviso do time.
    expect(await abrirAviso(daAgencia(), sdc, { avisoId: primeiro.id, agora: no("2027-01-12") })).toBeNull();

    expect(await marcarAvisosComoLidos(doTime(colega), escrita(colega), { agora: no("2027-01-12") })).toBe(6);
    expect(await marcarAvisosComoLidos(doTime(colega), escrita(colega), { agora: no("2027-01-12") })).toBe(0);
    expect(await carregarSinoDeAvisos(doTime(colega))).toMatchObject({ naoLidos: 0 });
    expect(await carregarSinoDeAvisos(daAgencia())).toMatchObject({ total: 1, naoLidos: 1 });
  });

  it("a líder desliga um tipo: ele para de sair, e o que já saiu continua no sino", async () => {
    expect((await carregarConfiguracaoDeAvisos()).itens.every((item) => item.ligado)).toBe(true);
    expect(await definirAviso({ tipo: "TRILHA_APROVADA", ligado: false }, escrita(lider), no("2027-01-13"))).toEqual({ nome: "Escala aprovada", ligado: false });
    expect((await carregarConfiguracaoDeAvisos()).itens.filter((item) => !item.ligado).map((item) => item.tipo)).toEqual(["TRILHA_APROVADA"]);
    await expect(definirAviso({ tipo: "INVENTADO", ligado: false }, escrita(lider), no("2027-01-13"))).rejects.toThrow(/Tipo de aviso desconhecido/);

    const aprovadas = async () => (await titulos(doTime(colega))).filter((titulo) => titulo.startsWith("Aprovada")).length;
    const quantas = await aprovadas();
    await escalas.reabrirTrilha({ eventoId, tipo: "COM_VOO", motivo: "Conferir de novo" }, em("2027-01-13", lider));
    await escalas.enviarTrilha({ eventoId, tipo: "COM_VOO", statusEsperado: "EM_MONTAGEM" }, em("2027-01-13"));
    await escalas.aprovarTrilha({ eventoId, tipo: "COM_VOO" }, em("2027-01-13", lider));
    expect(await aprovadas()).toBe(quantas);
    await definirAviso({ tipo: "TRILHA_APROVADA", ligado: true }, escrita(lider), no("2027-01-13"));
  });

  it("avisos com mais de 90 dias são apagados, com as marcas de lido", async () => {
    const antes = (await um(`select count(*)::int as avisos from eventos.aviso`)).avisos as number;
    expect(antes).toBeGreaterThan(8);
    // Os avisos do teste foram gravados agora (relógio do banco): para o job rodando daqui a 91 dias, todos passaram do
    // prazo de guarda, inclusive os que essa mesma rodada acabou de gravar (em produção esses têm a data do dia).
    const resumo = await gerarAvisosDoDia(banco.db, new Date(Date.now() + 91 * 24 * 60 * 60 * 1000));
    expect(resumo.apagados).toBe(antes + resumo.gravados);
    expect(await um(`select (select count(*)::int from eventos.aviso) as avisos, (select count(*)::int from eventos.aviso_lido) as lidos`)).toEqual({ avisos: 0, lidos: 0 });
  });

  it("papéis: o worker lê o que os avisos do dia precisam e grava avisos; não escreve em pedido nem lê o core", async () => {
    const NEGADO = /permission denied/;
    const novo = `insert into eventos.aviso (tipo, audiencia, titulo, detalhe, href, chave) values ('TRILHA_LIBERADA', 'TIME', 'Aviso de teste', '', '/inicio', $1) returning id`;
    expect(await banco.comoPapel("app_eventos_worker", novo, ["teste:worker"])).toHaveLength(1);
    expect(await banco.comoPapel("app_eventos_worker", `select count(*) from eventos.pedido_sdc`)).toHaveLength(1);
    expect(await banco.comoPapel("app_eventos_worker", `select count(*) from eventos.configuracao`)).toHaveLength(1);
    await expect(banco.comoPapel("app_eventos_worker", `update eventos.pedido_sdc set andamento = null`)).rejects.toThrow(NEGADO);
    await expect(banco.comoPapel("app_eventos_worker", `select 1 from core.usuario`)).rejects.toThrow(NEGADO);
    await expect(banco.comoPapel("app_eventos_worker", `insert into eventos.aviso_lido (aviso_id, usuario_id) select id, $1 from eventos.aviso limit 1`, [lider])).rejects.toThrow(NEGADO);
    // A leitura das páginas não grava aviso; e o banco recusa público e caminho inválidos.
    await expect(banco.comoPapel("app_eventos_leitura", novo, ["teste:leitura"])).rejects.toThrow(NEGADO);
    await expect(banco.sql(`insert into eventos.aviso (tipo, audiencia, titulo, detalhe, href, chave) values ('TRILHA_LIBERADA', 'TODOS', 'Aviso', '', '/inicio', 'x:1')`)).rejects.toThrow(/aviso_audiencia_check/);
    await expect(banco.sql(`insert into eventos.aviso (tipo, audiencia, titulo, detalhe, href, chave) values ('TRILHA_LIBERADA', 'TIME', 'Aviso', '', 'https://fora.exemplo', 'x:2')`)).rejects.toThrow(/aviso_href_check/);
  });
});
