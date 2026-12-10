import { readFileSync } from "node:fs";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { criarRepositorioComunicacao, gerarCopysDaEquipe, modeloEmUso } from "@/modules/comunicacao";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { limparDemo } from "../../../../scripts/demo/limpar";
import { semearDemo } from "../../../../scripts/demo/semear";

import { ATOR_DO_TESTE, marcarBanco, prepararSessaoDoSeed, urlDaSessaoDoSeed } from "./preparo";

// O seed completo num banco parecido com o de produção: tipos de evento, funções, pessoas em quatro estados e um
// calendário que vai de dezembro de 2026 a dezembro de 2027, visto de 27/07/2027.

const HOJE = "2027-07-27";
const DESDE = "2026-12-15";
const UP = path.resolve(import.meta.dirname, "../../../core/db/migrations/0031_seed-demo-completo.sql");
const DOWN = path.resolve(import.meta.dirname, "../../../core/db/migrations/0031_seed-demo-completo.down.sql");

const FUNCOES = ["LIDER_MC", "STAFF", "STAFF_LIDER", "LIDER_EVENTO", "LIDER", "DJ", "SOCIAL_MEDIA", "FOTOGRAFO", "CAMARIM"];
const CIDADES = [
  ["SP", "São Paulo"],
  ["SC", "Florianópolis"],
  ["RS", "Porto Alegre"],
  ["GO", "Goiânia"],
] as const;
const TABELAS_COM_ID = ["local", "escala", "carona", "convocacao", "trilha_escala", "mensagem", "pedido_sdc", "trecho_voo", "hospedagem", "quarto", "enquete", "solicitacao_custo", "custo_item", "deslocamento"];
const TODAS = [...TABELAS_COM_ID, "voo_previsto", "quarto_ocupante", "enquete_evento", "disponibilidade", "evento", "escala_confirmada"];

describe.skipIf(!TEST_DATABASE_URL)("seed completo: o painel como se o time usasse há meses", () => {
  let teste: BancoDeTeste;
  let url = "";
  const eventos = new Map<string, string>();
  let escalaDaRegra = "";
  let eventoReal = "";

  const linhas = async <T>(texto: string, params: unknown[] = []) => (await teste.sql(texto, params)) as T[];
  const um = async (texto: string, params: unknown[] = []) => (await linhas<Record<string, string>>(texto, params))[0]!;
  const opcoes = () => ({ url, alvo: "local" as const, atorUsuarioId: ATOR_DO_TESTE, hoje: HOJE, desde: DESDE });
  const estado = async () =>
    linhas<{ codigo: string; status_escala: string; aprovado: boolean }>(
      `select codigo, status_escala, aprovado_em is not null as aprovado from eventos.evento where codigo like 'DM%' order by codigo`,
    );

  beforeAll(async () => {
    teste = await criarBancoDeTeste();
    const base = new URL(TEST_DATABASE_URL!);
    const nome = (await um("select current_database() as nome")).nome!;
    await prepararSessaoDoSeed(teste.sql);
    await marcarBanco(teste.sql, "local");
    url = urlDaSessaoDoSeed(base.toString(), nome);
    await teste.sql(`insert into core.usuario (id, email) values ($1, 'dono-completo@exemplo.test')`, [ATOR_DO_TESTE]);

    for (const codigo of FUNCOES) {
      await teste.sql(`insert into eventos.funcao (codigo, nome) select $1, initcap(replace($1, '_', ' ')) where not exists (select 1 from eventos.funcao where codigo = $1)`, [codigo]);
    }
    await teste.sql(`update eventos.funcao set ativo = true where codigo = any($1::text[])`, [FUNCOES]);
    for (const [sigla, nomeDoTipo] of [
      ["MC", "Masterclass"],
      ["ASM", "A Sua Melhor Versão"],
      ["CONF", "Confronto"],
    ]) {
      await teste.sql(`insert into eventos.tipo_evento (sigla, nome) select $1, $2 where not exists (select 1 from eventos.tipo_evento where sigla = $1)`, [sigla, nomeDoTipo]);
    }
    await teste.sql(`update eventos.tipo_evento set funcoes_habilitadas = '{}'`);
    await teste.sql(`update eventos.modelo_copy set ativo = false where tipo = 'ESCALACAO'`);
    await teste.sql(
      `insert into eventos.modelo_copy (tipo, nome, corpo, ativo)
       values ('ESCALACAO', 'Escalação da demonstração',
               'Você foi {{genero:ESCALADO|ESCALADA}} para o {{evento.tipo}} em {{evento.cidade}}, {{evento.data}}, às {{evento.horario}}. Custos: {{link_custos}}', true)`,
    );
    await teste.sql(
      `insert into eventos.configuracao (chave, valor) values ('link_custos', 'https://custos.exemplo.test/form')
       on conflict (chave) do update set valor = excluded.valor`,
    );

    const locais = new Map<string, string>();
    for (const [uf, cidade] of CIDADES) {
      locais.set(uf, (await um(`insert into eventos.local (nome, tipo, cidade, uf) values ($1, 'EVENTO', $2, $3) returning id`, [`Centro de Eventos ${cidade}`, cidade, uf])).id!);
    }
    await teste.sql(
      `with pessoas as (
         insert into core.pessoa (id, nome_completo, telefone)
         select ('0a000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'Pessoa da demonstração ' || g, '(11) 99999-0000' from generate_series(1, 100) g
         returning id
       ), numeradas as (select id, row_number() over (order by id) as n from pessoas)
       insert into eventos.pessoa_evento (pessoa_id, uf, cidade, sexo)
       select id, (array['SP','SC','RS','GO'])[1 + n % 4], (array['São Paulo','Florianópolis','Porto Alegre','Goiânia'])[1 + n % 4],
              case when n % 2 = 0 then 'F' else 'M' end
         from numeradas`,
    );
    await teste.sql(`insert into eventos.pessoa_funcao (pessoa_id, funcao_id) select p.pessoa_id, f.id from eventos.pessoa_evento p cross join eventos.funcao f where f.codigo = any($1::text[])`, [FUNCOES]);
    await teste.sql(
      `insert into eventos.pessoa_veiculo (pessoa_id, lugares)
       select pessoa_id, 5 from (select pessoa_id, row_number() over (order by pessoa_id) as n from eventos.pessoa_evento) x where n % 2 = 0`,
    );

    const calendario: [codigo: string, dia: string, tipo: string, uf: string][] = [
      ["DM01", "2026-11-20", "ASM", "SP"], // antes do começo do histórico
      ["DM02", "2026-12-20", "ASM", "SP"],
      ["DM03", "2027-02-10", "MC", "SC"],
      ["DM04", "2027-03-15", "CONF", "SC"],
      ["DM05", "2027-05-05", "ASM", "SP"],
      ["DM06", "2027-07-20", "MC", "RS"],
      ["DM07", "2027-07-30", "MC", "SP"],
      ["DM08", "2027-08-10", "ASM", "GO"],
      ["DM09", "2027-08-31", "ASM", "SP"],
      ["DM10", "2027-09-20", "ASM", "RS"],
      ["DM11", "2027-10-15", "ASM", "SP"],
      ["DM12", "2027-10-28", "CONF", "SC"],
      ["DM13", "2027-12-10", "ASM", "SP"], // longe demais
      ["DM14", "2027-04-10", "ASM", "SP"], // já tem vagas da regra, sem confirmar
      ["DM15", "2027-06-12", "ASM", "SP"], // já tem gente de verdade: o seed não toca
    ];
    for (const [codigo, dia, tipo, uf] of calendario) {
      const criado = await um(
        // Id fixo: o gerador varia pelos ids, e id sorteado deixaria o resultado diferente a cada rodada.
        `insert into eventos.evento (id, nome, codigo, inicio, fim, status, tipo_evento_id, local_id)
         values (('0b000000-0000-4000-8000-0000000000' || right($2, 2))::uuid, $1, $2, ($3 || ' 09:00-03')::timestamptz, ($3 || ' 19:00-03')::timestamptz, 'PLANEJADO',
                 (select id from eventos.tipo_evento where sigla = $4), $5)
         returning id`,
        [`Evento ${codigo}`, codigo, dia, tipo, locais.get(uf)],
      );
      eventos.set(codigo, criado.id!);
    }
    await teste.sql(`insert into eventos.evento (nome, codigo, inicio, fim, status) values ('Cancelado', 'DM99', '2027-05-20 09:00-03', '2027-05-20 19:00-03', 'CANCELADO')`);
    await teste.sql(`update eventos.evento set status_escala = 'RASCUNHO' where codigo in ('DM14', 'DM15')`);
    escalaDaRegra = (
      await um(
        `insert into eventos.escala (id, evento_id, funcao_id, data, hora_inicio, hora_fim, quantidade_vagas, status, origem)
         values ('0c000000-0000-4000-8000-000000000014', $1, (select id from eventos.funcao where codigo = 'STAFF'), '2027-04-10', '07:30', '18:00', 5, 'ABERTA', 'REGRA') returning id`,
        [eventos.get("DM14")],
      )
    ).id!;
    eventoReal = eventos.get("DM15")!;
    const escalaReal = await um(
      `insert into eventos.escala (evento_id, funcao_id, data, hora_inicio, hora_fim, quantidade_vagas, status, origem)
       values ($1, (select id from eventos.funcao where codigo = 'STAFF'), '2027-06-12', '08:00', '18:00', 3, 'ABERTA', 'REGRA') returning id`,
      [eventoReal],
    );
    await teste.sql(`insert into eventos.convocacao (escala_id, pessoa_id, status) select $1, pessoa_id, 'ACEITA' from eventos.pessoa_evento order by pessoa_id limit 1`, [escalaReal.id]);
  }, 120_000);

  afterAll(async () => {
    await teste?.encerrar();
  });

  it("preenche tudo, a copy aparece como enviada na tela, repetir não insere nada e a limpeza devolve o banco", async () => {
    const antes = await estado();
    const primeira = await semearDemo(opcoes());
    for (const tabela of TODAS) expect(primeira.contagens[tabela] ?? 0, tabela).toBeGreaterThan(0);

    // Nada de fora do alcance nem do evento que já tinha gente de verdade.
    const tocados = await linhas<{ codigo: string }>(
      `select distinct e.codigo from eventos.evento e join eventos.escala s on s.evento_id = e.id join eventos.convocacao c on c.escala_id = s.id
        where substring(c.id::text, 15, 1) = '5' order by 1`,
    );
    expect(tocados.map((linha) => linha.codigo)).toEqual(["DM02", "DM03", "DM04", "DM05", "DM06", "DM07", "DM08", "DM09", "DM10", "DM11", "DM12", "DM14"]);
    const depois = new Map((await estado()).map((linha) => [linha.codigo, linha]));
    for (const codigo of ["DM01", "DM13"]) expect(depois.get(codigo)!.status_escala).toBe("SEM_ESCALA");
    expect(depois.get("DM15")!.status_escala).toBe("RASCUNHO");
    for (const codigo of ["DM02", "DM03", "DM04", "DM05", "DM06", "DM14"]) expect(depois.get(codigo)!.status_escala, codigo).toBe("COMUNICADA");
    for (const linha of depois.values()) expect(linha.aprovado, linha.codigo).toBe(["APROVADA", "COMUNICADA"].includes(linha.status_escala));

    // As vagas que a regra já tinha criado foram usadas e confirmadas; nenhuma escala nova nesse evento.
    const regra = await um(`select confirmada_em is not null as confirmada, (select count(*) from eventos.convocacao c where c.escala_id = s.id and c.status = 'ACEITA')::int as gente from eventos.escala s where s.id = $1`, [escalaDaRegra]);
    expect(regra).toMatchObject({ confirmada: true, gente: 5 });
    expect((await um(`select count(*)::int as n from eventos.escala where evento_id = $1`, [eventos.get("DM14")])).n).toBe(1);

    // A tela de comunicação calcula a situação com o mesmo motor: evento feito, tudo enviado; evento por vir, parte por enviar.
    const repo = criarRepositorioComunicacao(teste.db);
    const modelo = modeloEmUso(await repo.modelos(), "ESCALACAO");
    expect(modelo).not.toBeNull();
    const situacoes = async (codigo: string) => {
      const doEvento = await repo.eventos({ eventoId: eventos.get(codigo)! });
      const copys = await gerarCopysDaEquipe(repo, { eventos: doEvento, modelo: modelo!, instante: new Date() });
      return copys.map((copy) => copy.situacao);
    };
    const feito = await situacoes("DM05");
    expect(feito.length).toBeGreaterThan(5);
    expect(new Set(feito)).toEqual(new Set(["ENVIADA"]));
    const porVir = await situacoes("DM08");
    expect(porVir).toContain("ENVIADA");
    expect(porVir).toContain("PRONTA");
    expect(porVir).not.toContain("DESATUALIZADA");

    // Voos: emitidos no evento feito, pedido aberto para o voo de daqui a quase três meses, previsto antes da aprovação.
    const voos = await linhas<{ codigo: string; situacao: string; n: number }>(
      `select e.codigo, p.situacao, count(*)::int as n from eventos.pedido_sdc p join eventos.evento e on e.id = p.evento_id where p.tipo = 'VOO' group by 1, 2`,
    );
    expect(voos.filter((linha) => linha.codigo === "DM05").map((linha) => linha.situacao)).toEqual(["EMITIDO"]);
    expect(voos.some((linha) => linha.codigo === "DM11" && linha.situacao === "PEDIDO")).toBe(true);
    expect((await um(`select count(*)::int as n from eventos.voo_previsto where evento_id = $1`, [eventos.get("DM12")])).n).toBeGreaterThan(0);
    const hoteis = await linhas<{ nome: string; tipo: string; origem: string }>(`select nome, tipo, origem from eventos.local where substring(id::text, 15, 1) = '5'`);
    expect(hoteis.length).toBeGreaterThan(0);
    expect(hoteis.every((hotel) => hotel.tipo === "HOTEL" && hotel.origem === "EVENTOS" && hotel.nome.startsWith("Hotel Demonstração"))).toBe(true);

    // Custos: só de evento que já aconteceu, com o total batendo com itens e deslocamentos, e pago só o que foi aprovado.
    const custos = await linhas<{ codigo: string; status_auditoria: string; status_financeiro: string; total_centavos: number; soma: number; pago: boolean; auditado: boolean }>(
      `select e.codigo, s.status_auditoria, s.status_financeiro, s.total_centavos, s.pago_em is not null as pago, s.auditado_em is not null as auditado,
              (coalesce((select sum(round(i.quantidade * i.valor_centavos)) from eventos.custo_item i where i.solicitacao_id = s.id), 0)
               + coalesce((select sum(d.total_centavos) from eventos.deslocamento d where d.solicitacao_id = s.id), 0))::int as soma
         from eventos.solicitacao_custo s join eventos.evento e on e.id = s.evento_id`,
    );
    expect(custos.length).toBeGreaterThan(10);
    expect(new Set(custos.map((custo) => custo.codigo))).toEqual(new Set(["DM02", "DM03", "DM04", "DM05", "DM06", "DM14"]));
    for (const custo of custos) {
      expect(custo.total_centavos).toBe(custo.soma);
      expect(custo.total_centavos).toBeGreaterThan(0);
      expect(custo.auditado).toBe(custo.status_auditoria !== "PENDENTE");
      if (custo.pago) expect(custo.status_auditoria).toBe("APROVADO");
      if (custo.status_auditoria !== "APROVADO") expect(custo.status_financeiro).toBe("AGUARDANDO_AUDITORIA");
    }
    expect(custos.some((custo) => custo.status_financeiro === "PAGO")).toBe(true);
    expect((await um(`select count(distinct protocolo)::int as n from eventos.solicitacao_custo where protocolo ~ '^STF-[0-9]{6}-9[0-9]{4}$'`)).n).toBe(custos.length);

    const total = (await um(`select count(*)::int as n from eventos.seed_item where removido_em is null`)).n;
    expect(Number(total)).toBe(primeira.inseridos);
    const segunda = await semearDemo(opcoes());
    expect(segunda.inseridos).toBe(0);
    expect(segunda.auditoria).toBe(false);

    const limpo = await limparDemo({ url, alvo: "local", atorUsuarioId: ATOR_DO_TESTE, aplicar: true });
    expect(limpo.bloqueios).toEqual([]);
    expect(limpo.removidos).toBe(primeira.inseridos);
    for (const tabela of TABELAS_COM_ID) {
      expect(Number((await um(`select count(*)::int as n from eventos.${tabela} where substring(id::text, 15, 1) = '5'`)).n), tabela).toBe(0);
    }
    const restos = await um(
      `select (select count(*) from eventos.voo_previsto)::int as previstos, (select count(*) from eventos.quarto_ocupante)::int as ocupantes,
              (select count(*) from eventos.disponibilidade)::int as respostas, (select count(*) from eventos.enquete_evento)::int as enquetes,
              (select count(*) from eventos.convocacao)::int as convocacoes`,
    );
    expect(restos).toEqual({ previstos: 0, ocupantes: 0, respostas: 0, enquetes: 0, convocacoes: 1 });
    expect(await estado()).toEqual(antes);
    expect((await um(`select confirmada_em is null as aberta from eventos.escala where id = $1`, [escalaDaRegra])).aberta).toBe(true);
    expect((await limparDemo({ url, alvo: "local", atorUsuarioId: ATOR_DO_TESTE, aplicar: true })).removidos).toBe(0);
  }, 120_000);

  it("a limpeza deixa como está o que alguém mudou depois do seed", async () => {
    await semearDemo(opcoes());
    await teste.sql(`update eventos.evento set status_escala = 'RASCUNHO', aprovado_em = null where codigo = 'DM05'`);
    await limparDemo({ url, alvo: "local", atorUsuarioId: ATOR_DO_TESTE, aplicar: true });
    const depois = new Map((await estado()).map((linha) => [linha.codigo, linha.status_escala]));
    expect(depois.get("DM05")).toBe("RASCUNHO");
    expect(depois.get("DM04")).toBe("SEM_ESCALA");
    await teste.sql(`update eventos.evento set status_escala = 'SEM_ESCALA' where codigo = 'DM05'`);
  }, 120_000);

  it("trocar: tira a demonstração anterior e grava a nova na mesma execução", async () => {
    const primeira = await semearDemo(opcoes());
    expect(primeira.removidosAntes).toBeUndefined();
    const troca = await semearDemo({ ...opcoes(), trocar: true });
    expect(troca.removidosAntes).toBe(primeira.inseridos);
    expect(troca.inseridos).toBe(primeira.inseridos);
    expect(troca.contagens).toEqual(primeira.contagens);
    expect(Number((await um(`select count(*)::int as n from eventos.seed_item where removido_em is null`)).n)).toBe(troca.inseridos);
    expect(Number((await um(`select count(*)::int as n from eventos.registro_acao where acao = 'SEED_DEMO_LIMPO'`)).n)).toBeGreaterThan(0);
    await limparDemo({ url, alvo: "local", atorUsuarioId: ATOR_DO_TESTE, aplicar: true });
    // Sem demonstração anterior, trocar só grava.
    const semAnterior = await semearDemo({ ...opcoes(), trocar: true });
    expect(semAnterior.removidosAntes).toBe(0);
    expect(semAnterior.inseridos).toBe(primeira.inseridos);
    await limparDemo({ url, alvo: "local", atorUsuarioId: ATOR_DO_TESTE, aplicar: true });
  }, 120_000);

  it("o papel do seed só cria escala manual e hotel, e só altera as duas colunas de linha que está no manifesto", async () => {
    const recusa = async (texto: string, params: unknown[] = []) =>
      teste.comConexao(async (cliente) => {
        await cliente.query("begin");
        try {
          await cliente.query("set local role app_eventos_seed");
          const resultado = await cliente.query(texto, params);
          return { linhas: resultado.rowCount ?? 0, code: null as string | null };
        } catch (erro) {
          return { linhas: 0, code: String((erro as { code?: string }).code ?? "") };
        } finally {
          await cliente.query("rollback");
        }
      });
    const evento = eventos.get("DM13")!;
    const v5 = "0b0e1a52-3c4d-5e6f-8a7b-9c0d1e2f3a4b";
    const escala = `insert into eventos.escala (id, evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status, origem) values ($1, $2, '2027-12-10', '08:00', '18:00', 1, 'ABERTA', $3)`;
    expect((await recusa(escala, [v5, evento, "MANUAL"])).linhas).toBe(1);
    expect((await recusa(escala, [v5, evento, "REGRA"])).code).toBe("42501");
    expect((await recusa(escala, ["0b0e1a52-3c4d-7e6f-8a7b-9c0d1e2f3a4b", evento, "MANUAL"])).code).toBe("42501");
    const local = `insert into eventos.local (id, nome, tipo, cidade, uf, origem) values ($1, 'Lugar', $2, 'São Paulo', 'SP', 'EVENTOS')`;
    expect((await recusa(local, [v5, "HOTEL"])).linhas).toBe(1);
    expect((await recusa(local, [v5, "EVENTO"])).code).toBe("42501");
    // Sem item no manifesto, o UPDATE não alcança a linha; coluna fora das duas concedidas nem chega à política.
    expect(await recusa(`update eventos.evento set status_escala = 'RASCUNHO' where id = $1`, [evento])).toEqual({ linhas: 0, code: null });
    expect((await recusa(`update eventos.evento set nome = 'Outro' where id = $1`, [evento])).code).toBe("42501");
    expect((await recusa(`update eventos.escala set quantidade_vagas = 9 where id = $1`, [escalaDaRegra])).code).toBe("42501");
    expect((await recusa(`delete from eventos.escala where id = $1`, [escalaDaRegra])).linhas).toBe(0);
    expect((await recusa(`delete from eventos.local where tipo = 'EVENTO'`)).linhas).toBe(0);
    expect((await recusa(`select 1 from core.pessoa limit 1`)).code).toBe("42501");
  });

  it("a 0031 desfaz e refaz sem sobra", async () => {
    await teste.sql(readFileSync(DOWN, "utf8"));
    const semColunas = await linhas<{ column_name: string }>(`select column_name from information_schema.columns where table_schema = 'eventos' and table_name = 'seed_item' and column_name in ('antes', 'depois')`);
    expect(semColunas).toHaveLength(0);
    const politicas = await linhas<{ n: number }>(`select count(*)::int as n from pg_policies where schemaname = 'eventos' and tablename in ('carona', 'enquete', 'disponibilidade', 'funcao') and 'app_eventos_seed' = any(roles)`);
    expect(politicas[0]!.n).toBe(0);
    await teste.sql(readFileSync(UP, "utf8"));
    const primeira = await semearDemo(opcoes());
    expect(primeira.inseridos).toBeGreaterThan(0);
    await limparDemo({ url, alvo: "local", atorUsuarioId: ATOR_DO_TESTE, aplicar: true });
  }, 120_000);
});
