import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { copyNaTela } from "@/fluxos/comunicacao/copys-na-tela";
import { gerarAvisosDoDia } from "@/jobs/avisos-do-dia";
import { sincronizarColaboradores } from "@/jobs/sincronizar-colaboradores";
import { sincronizarTurmas } from "@/jobs/sincronizar-turmas";
import { tratarExcecaoDoEvento } from "@/jobs/excecoes-do-evento";
import type { ColaboradorRecebido } from "@/core/integrations/iam-control";
import { criarRepositorioComunicacao } from "@/modules/comunicacao";
import { criarRepositorioTrilhas, criarRepositorioVagas } from "@/modules/escala";
import { criarRepositorioSincronizacao } from "@/modules/eventos";
import { criarRepositorioColaboradores } from "@/modules/pessoas";
import { APROVACAO_DO_USUARIO, RecusaDaGuarda } from "@/modules/demo-seed";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

import { limparDemo } from "../../../../scripts/demo/limpar";
import { RecusaDaPremissa } from "../../../../scripts/demo/precheck";
import { semearDemo } from "../../../../scripts/demo/semear";
import { exigirComentarioDeProducao } from "../../../../scripts/demo/sessao";

import { ATOR_DO_TESTE, marcarBanco, prepararSessaoDoSeed, urlDaSessaoDoSeed } from "./preparo";

const HASH_EXISTENTES = `
select 'pessoa '||md5(coalesce(string_agg(p::text,'|' order by id), '')) from core.pessoa p where substring(id::text,15,1)<>'5'
union all select 'evento '||md5(coalesce(string_agg(p::text,'|' order by id), '')) from eventos.evento p where substring(id::text,15,1)<>'5'
union all select 'escala '||md5(coalesce(string_agg(p::text,'|' order by id), '')) from eventos.escala p where substring(id::text,15,1)<>'5'
union all select 'convocacao '||md5(coalesce(string_agg(p::text,'|' order by id), '')) from eventos.convocacao p where substring(id::text,15,1)<>'5'
union all select 'pedido_sdc '||md5(coalesce(string_agg(p::text,'|' order by id), '')) from eventos.pedido_sdc p where substring(id::text,15,1)<>'5'
union all select 'local '||md5(coalesce(string_agg(p::text,'|' order by id), '')) from eventos.local p where substring(id::text,15,1)<>'5'
order by 1`;

const MIGRACAO = path.resolve(import.meta.dirname, "../../../core/db/migrations/0030_seed-demo.sql");
const DOWN = path.resolve(import.meta.dirname, "../../../core/db/migrations/0030_seed-demo.down.sql");

class RollbackProposital extends Error {}

describe.skipIf(!TEST_DATABASE_URL)("seed de demonstração no Postgres descartável", () => {
  let teste: BancoDeTeste;
  let url = "";
  let ator = "";
  let futuroId = "";
  let escalaOcupada = "";
  let pessoaOcupada = "";
  const opcoes = () => ({ url, alvo: "local" as const, atorUsuarioId: ator });

  const um = async (texto: string, params: unknown[] = []) => ((await teste.sql(texto, params)) as Record<string, string>[])[0]!;
  const hashes = async () => (await teste.sql(HASH_EXISTENTES)) as Record<string, string>[];
  const alterada = (linha: Record<string, string>) => /^(evento|escala) /.test(Object.values(linha)[0] ?? "");
  const semAlteradas = (linhas: Record<string, string>[]) => linhas.filter((linha) => !alterada(linha));
  const soAlteradas = (linhas: Record<string, string>[]) => linhas.filter(alterada);

  beforeAll(async () => {
    teste = await criarBancoDeTeste();
    const base = new URL(TEST_DATABASE_URL!);
    const nome = (await teste.sql("select current_database() as nome")) as { nome: string }[];
    await prepararSessaoDoSeed(teste.sql);
    await marcarBanco(teste.sql, "local");
    ator = ATOR_DO_TESTE;
    url = urlDaSessaoDoSeed(base.toString(), nome[0]!.nome);
    await teste.sql(`insert into core.usuario (id, email) values ($1, 'dono-seed@exemplo.test')`, [ator]);
    await teste.sql(`insert into eventos.local (nome, tipo, cidade, uf) values ('Hotel Sintetico', 'HOTEL', 'Sao Paulo', 'SP')`);
    for (let i = 1; i <= 8; i += 1) {
      const pessoa = await um(`insert into core.pessoa (nome_completo, telefone) values ($1, '(11) 99999-0000') returning id`, [`Pessoa ${i}`]);
      await teste.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [pessoa.id]);
      if (i === 1) pessoaOcupada = pessoa.id!;
    }
    for (let i = 1; i <= 12; i += 1) {
      const evento = await um(
        `insert into eventos.evento (nome, codigo, inicio, fim, status, status_escala, aprovado_em)
         values ($1, $2, now() - ($3 || ' days')::interval, now() - ($4 || ' days')::interval, 'PLANEJADO', 'COMUNICADA', now() - interval '60 days')
         returning id`,
        [`Passado ${i}`, `PSP${String(i).padStart(3, "0")}`, String(40 + i), String(39 + i)],
      );
      const escala = await um(
        `insert into eventos.escala (evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
         values ($1, (now() - ($2 || ' days')::interval)::date, '08:00', '18:00', 12, 'ABERTA') returning id`,
        [evento.id, String(40 + i)],
      );
      if (i === 1) escalaOcupada = escala.id!;
    }
    await teste.sql(`insert into eventos.convocacao (escala_id, pessoa_id, status) values ($1, $2, 'ACEITA')`, [escalaOcupada, pessoaOcupada]);
    const futuro = await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, status_escala, aprovado_em)
       values ('Futuro', 'FSP001', now() + interval '3 days', now() + interval '4 days', 'PLANEJADO', 'APROVADA', now())
       returning id`,
    );
    futuroId = futuro.id!;
    await teste.sql(
      `insert into eventos.escala (evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
       values ($1, (now() + interval '3 days')::date, '08:00', '18:00', 12, 'ABERTA')`,
      [futuroId],
    );
    const fora = await um(
      `insert into eventos.evento (nome, codigo, inicio, fim, status, status_escala, aprovado_em)
       values ('Fora da janela', 'FSP900', now() - interval '200 days', now() - interval '199 days', 'PLANEJADO', 'COMUNICADA', now() - interval '210 days')
       returning id`,
    );
    const escalaFora = await um(
      `insert into eventos.escala (evento_id, data, hora_inicio, hora_fim, quantidade_vagas, status)
       values ($1, (now() - interval '200 days')::date, '08:00', '18:00', 4, 'ABERTA') returning id`,
      [fora.id],
    );
    const pessoaFora = await um(`insert into core.pessoa (nome_completo) values ('Pessoa fora') returning id`);
    await teste.sql(`insert into eventos.pessoa_evento (pessoa_id) values ($1)`, [pessoaFora.id]);
    await teste.sql(`insert into eventos.convocacao (escala_id, pessoa_id, status) values ($1, $2, 'ACEITA')`, [escalaFora.id, pessoaFora.id]);
    await teste.sql(
      `insert into eventos.evento (nome, codigo, inicio, fim, status)
       values ('Cancelado', 'FSP901', now() - interval '10 days', now() - interval '9 days', 'CANCELADO')`,
    );
  }, 120_000);

  afterAll(async () => {
    await teste?.encerrar();
  });

  it("os papéis do app e do worker existem, e o do seed nasce sem privilégio", async () => {
    const papeis = (await teste.sql(`select rolname from pg_roles where rolname in ('app_eventos', 'app_eventos_worker', 'app_eventos_seed') order by 1`)) as { rolname: string }[];
    expect(papeis.map((p) => p.rolname)).toEqual(["app_eventos", "app_eventos_seed", "app_eventos_worker"]);
    const papel = (await teste.sql(
      `select rolcanlogin, rolinherit, rolbypassrls, rolcreaterole, rolsuper from pg_roles where rolname = 'app_eventos_seed'`,
    )) as { rolcanlogin: boolean; rolinherit: boolean; rolbypassrls: boolean; rolcreaterole: boolean; rolsuper: boolean }[];
    expect(papel[0]).toEqual({ rolcanlogin: false, rolinherit: false, rolbypassrls: false, rolcreaterole: false, rolsuper: false });
  });

  it("a guarda aborta com ref errada e com o comentário do papel errado", async () => {
    await expect(semearDemo({ url, alvo: "producao", refDigitada: "nao-e-a-ref", refEsperada: "abcdefghijklmnopqrst", atorUsuarioId: ator })).rejects.toMatchObject({ motivo: "ref-errada" });
    await teste.comConexao(async (cliente) => {
      await expect(exigirComentarioDeProducao(cliente)).rejects.toBeInstanceOf(RecusaDaGuarda);
    });
  });

  it("aborta sem gravar quando há staff com iam_control_user_id", async () => {
    await teste.sql("update eventos.pessoa_evento set iam_control_user_id = 77 where pessoa_id = $1", [pessoaOcupada]);
    await expect(semearDemo(opcoes())).rejects.toBeInstanceOf(RecusaDaPremissa);
    const linhas = (await teste.sql("select count(*)::int as n from eventos.seed_item")) as { n: number }[];
    expect(linhas[0]!.n).toBe(0);
    await teste.sql("update eventos.pessoa_evento set iam_control_user_id = null where pessoa_id = $1", [pessoaOcupada]);
  });

  it("o modo local recusa o marcador de produção e a ausência de marcador", async () => {
    await marcarBanco(teste.sql, "producao");
    await expect(semearDemo(opcoes())).rejects.toMatchObject({ motivo: "ambiente-producao" });
    await marcarBanco(teste.sql, null);
    await expect(semearDemo(opcoes())).rejects.toMatchObject({ motivo: "marcador-ausente" });
    await marcarBanco(teste.sql, "local");
    const linhas = (await teste.sql("select count(*)::int as n from eventos.seed_item")) as { n: number }[];
    expect(linhas[0]!.n).toBe(0);
  });

  it("ator inexistente falha antes de escrever, mesmo sem linha para inserir", async () => {
    await expect(semearDemo({ ...opcoes(), atorUsuarioId: "00000000-0000-4000-8000-000000000099" })).rejects.toMatchObject({ motivo: "ator-divergente" });
    const linhas = (await teste.sql("select count(*)::int as n from eventos.seed_item")) as { n: number }[];
    expect(linhas[0]!.n).toBe(0);
  });

  it("semeia, a segunda execução insere 0 sem auditoria, e a limpeza só mexe no manifesto", async () => {
    const antes = await hashes();
    const primeira = await semearDemo(opcoes());
    expect(primeira.inseridos).toBeGreaterThan(0);
    expect(primeira.auditoria).toBe(true);
    const auditoria = (await teste.sql(
      `select dados->>'session_user' as session_user, dados->>'application_name' as application_name, dados->>'host' as host, dados->>'aprovacao' as aprovacao
         from eventos.registro_acao where acao = 'SEED_DEMO_EXECUTADO'`,
    )) as { session_user: string; application_name: string; host: string; aprovacao: string }[];
    expect(auditoria[0]).toMatchObject({ session_user: "eventos_seed_sessao", application_name: "eventos-demo-seed", host: "127.0.0.1", aprovacao: APROVACAO_DO_USUARIO });
    const parReal = (await teste.sql(
      `select substring(id::text, 15, 1) as versao from eventos.convocacao where escala_id = $1 and pessoa_id = $2`,
      [escalaOcupada, pessoaOcupada],
    )) as { versao: string }[];
    expect(parReal).toHaveLength(1);
    expect(parReal[0]!.versao).not.toBe("5");
    // O seed completo altera duas coisas em linha que já existia: o status da escala do evento e a confirmação das vagas.
    expect(semAlteradas(await hashes())).toEqual(semAlteradas(antes));
    const alteradas = (await teste.sql(
      `select tabela, count(*)::int as n from eventos.seed_item where removido_em is null and antes is not null group by tabela order by tabela`,
    )) as { tabela: string; n: number }[];
    expect(alteradas.map((linha) => linha.tabela)).toEqual(["escala_confirmada", "evento"]);
    expect(primeira.contagens.convocacao).toBeGreaterThan(0);
    expect(primeira.contagens.trilha_escala).toBeGreaterThan(0);

    const segunda = await semearDemo(opcoes());
    expect(segunda.inseridos).toBe(0);
    expect(segunda.auditoria).toBe(false);
    await expect(semearDemo({ ...opcoes(), atorUsuarioId: "00000000-0000-4000-8000-000000000099" })).rejects.toMatchObject({ motivo: "ator-divergente" });
    const auditorias = (await teste.sql(`select count(*)::int as n from eventos.registro_acao where acao = 'SEED_DEMO_EXECUTADO'`)) as { n: number }[];
    expect(auditorias[0]!.n).toBe(1);

    const total = (await teste.sql(`select count(*)::int as n from eventos.seed_item where removido_em is null`)) as { n: number }[];
    for (const papel of ["app_eventos", "app_eventos_worker"] as const) {
      const visto = (await teste.comoPapel(papel, "select count(*)::int as n from eventos.seed_item where removido_em is null")) as { n: number }[];
      expect(visto[0]!.n).toBe(total[0]!.n);
    }

    const worker = teste.dbComoPapel("app_eventos_worker");
    const app = teste.dbComoPapel("app_eventos");
    try {
      const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const trilhas = criarRepositorioTrilhas(worker.db);
      const semFiltro = await trilhas.quadro({ de: hoje, semNomes: true });
      const comFiltro = await trilhas.quadro({ de: hoje, semNomes: true, semSemeados: true });
      expect(semFiltro.map((e) => e.id)).toContain(futuroId);
      expect(comFiltro.map((e) => e.id)).not.toContain(futuroId);
      await gerarAvisosDoDia(worker.db, new Date());
      const avisos = (await teste.sql(`select count(*)::int as n from eventos.aviso where evento_id = $1`, [futuroId])) as { n: number }[];
      expect(avisos[0]!.n).toBe(0);

      await expect(
        worker.db.transaction(async (tx) => {
          await tratarExcecaoDoEvento(tx, futuroId, { codigo: "FSP001", nome: "Futuro", data: { de: { inicio: "2026-12-01", fim: "2026-12-02" }, para: { inicio: "2026-12-03", fim: "2026-12-04" } }, cancelou: false, voltou: false }, new Date());
          const criados = await tx.execute<{ n: number }>(sql`select count(*)::int as n from eventos.aviso where evento_id = ${futuroId}::uuid`);
          expect(criados.rows[0]?.n ?? 0).toBe(0);
          throw new RollbackProposital();
        }),
      ).rejects.toBeInstanceOf(RollbackProposital);

      const repo = criarRepositorioComunicacao(app.db);
      const equipe = await repo.equipe([futuroId]);
      const semeadas = equipe.filter((pessoa) => pessoa.semeada);
      expect(semeadas.length).toBeGreaterThan(0);
      for (const pessoa of semeadas) {
        const tela = copyNaTela({
          pessoa: { ...pessoa, funcao: "Staff" },
          copy: { texto: "Ola", partes: [], faltando: [], pronta: true, dadosHash: "abc" },
          situacao: "PRONTA",
          ultimaEnviada: null,
        });
        expect(tela.linkDoWhatsApp).toBeNull();
      }
    } finally {
      await worker.encerrar();
      await app.encerrar();
    }

    const manifestoAntes = (await teste.sql(`select md5(coalesce(string_agg(tabela || pk::text || pk2::text, ',' order by tabela, pk, pk2), '')) as h from eventos.seed_item where removido_em is null`)) as { h: string }[];
    await sincronizarColaboradores({
      iamControl: { listarColaboradores: async () => ({ total: 1, colaboradores: [colaboradorFalso()] }) },
      colaboradores: criarRepositorioColaboradores(teste.db),
      agora: new Date(),
    });
    await sincronizarTurmas({
      iamControl: { listarTurmas: async () => ({ a_partir_de: "2020-01-01", ate: null, total: 0, turmas: [] }) },
      eventos: criarRepositorioSincronizacao(teste.db),
      vagas: criarRepositorioVagas(teste.db, { origem: "SISTEMA" }),
      agora: new Date(),
    });
    const manifestoDepois = (await teste.sql(`select md5(coalesce(string_agg(tabela || pk::text || pk2::text, ',' order by tabela, pk, pk2), '')) as h from eventos.seed_item where removido_em is null`)) as { h: string }[];
    expect(manifestoDepois).toEqual(manifestoAntes);
    const historicoDemo = (await teste.sql(
      `select count(*)::int as n from eventos.registro_acao r
        where r.acao not like 'SEED_DEMO%'
          and r.entidade_id in (select pk from eventos.seed_item where removido_em is null and tabela not in ('voo_previsto', 'quarto_ocupante', 'disponibilidade', 'enquete_evento', 'evento', 'escala_confirmada'))`,
    )) as { n: number }[];
    expect(historicoDemo[0]!.n).toBe(0);
    await teste.sql("update eventos.pessoa_evento set iam_control_user_id = null");

    const antesDaLimpeza = await hashes();
    const convocacao = (await teste.sql(`select pk from eventos.seed_item where tabela = 'convocacao' and removido_em is null limit 1`)) as { pk: string }[];
    await teste.sql(`insert into eventos.presenca (convocacao_id, status) values ($1, 'PRESENTE')`, [convocacao[0]!.pk]);
    await expect(limparDemo({ ...opcoes(), aplicar: true })).rejects.toMatchObject({ code: "55000" });
    const ainda = (await teste.sql(`select count(*)::int as n from eventos.seed_item where removido_em is null`)) as { n: number }[];
    expect(ainda[0]!.n).toBe(total[0]!.n);
    await teste.sql(`delete from eventos.presenca where convocacao_id = $1`, [convocacao[0]!.pk]);

    await teste.sql(
      `insert into core.notificacao (tipo, convocacao_id, idempotency_key) values ('AVISO', $1, 'seed-teste-notificacao')`,
      [convocacao[0]!.pk],
    );
    const dry = await limparDemo({ ...opcoes(), aplicar: false });
    expect(dry.bloqueios).toContainEqual({ tipo: "notificacao", n: 1 });
    await expect(limparDemo({ ...opcoes(), aplicar: true })).rejects.toMatchObject({ code: "55000" });
    const aposNotificacao = (await teste.sql(`select count(*)::int as n from eventos.seed_item where removido_em is null`)) as { n: number }[];
    expect(aposNotificacao[0]!.n).toBe(total[0]!.n);
    await teste.sql(`delete from core.notificacao where idempotency_key = 'seed-teste-notificacao'`);

    const limpo = await limparDemo({ ...opcoes(), aplicar: true });
    expect(limpo.removidos).toBe(total[0]!.n);
    expect(limpo.auditoria).toBe(true);
    const limpoDados = (await teste.sql(
      `select dados->'execucoes' as execucoes from eventos.registro_acao where acao = 'SEED_DEMO_LIMPO' order by criado_em desc limit 1`,
    )) as { execucoes: string[] }[];
    expect(limpoDados[0]!.execucoes).toContain(primeira.execucao);
    const depoisDaLimpeza = await hashes();
    expect(semAlteradas(depoisDaLimpeza)).toEqual(semAlteradas(antesDaLimpeza));
    // A limpeza devolve o evento e a escala ao que eram antes do seed.
    expect(soAlteradas(depoisDaLimpeza)).toEqual(soAlteradas(antes));
    const sobras = (await teste.sql(
      `select (select count(*) from eventos.escala where substring(id::text, 15, 1) = '5')::int as escalas,
              (select count(*) from eventos.local where substring(id::text, 15, 1) = '5')::int as locais,
              (select count(*) from eventos.enquete where substring(id::text, 15, 1) = '5')::int as enquetes`,
    )) as { escalas: number; locais: number; enquetes: number }[];
    expect(sobras[0]).toEqual({ escalas: 0, locais: 0, enquetes: 0 });
    const vivos = (await teste.sql(`select count(*)::int as n from eventos.seed_item where removido_em is null`)) as { n: number }[];
    expect(vivos[0]!.n).toBe(0);

    await semearDemo(opcoes());
    const alvoHistorico = (await teste.sql(`select pk from eventos.seed_item where tabela = 'convocacao' and removido_em is null limit 1`)) as { pk: string }[];
    await teste.sql(
      `insert into eventos.registro_acao (entidade, entidade_id, acao, origem, dados) values ('CONVOCACAO', $1, 'RESPONDIDA', 'SISTEMA', '{}')`,
      [alvoHistorico[0]!.pk],
    );
    await expect(limparDemo({ ...opcoes(), aplicar: true })).rejects.toMatchObject({ code: "55000" });
    const depoisDoAborto = (await teste.sql(`select count(*)::int as n from eventos.convocacao where id = $1`, [alvoHistorico[0]!.pk])) as { n: number }[];
    expect(depoisDoAborto[0]!.n).toBe(1);
  });
});

function colaboradorFalso(): ColaboradorRecebido {
  return {
    id: 900001,
    nome: "Sync Falso",
    email: "sync-falso@exemplo.test",
    telefone: "11 90000-0000",
    cidade: "Campinas",
    estado: "SP",
    setores: [],
    funcoes: ["STAFF"],
    ativo: true,
    atualizado_em: "2026-12-08T12:00:00Z",
    excluido_em: null,
  };
}

function binario(nome: string): string {
  const pastas = ["/usr/bin", "/usr/local/bin"];
  try {
    const versoes = readdirSync("/usr/lib/postgresql").sort().reverse();
    for (const versao of versoes) pastas.unshift(`/usr/lib/postgresql/${versao}/bin`);
  } catch {
    // Instalação sem o layout do pacote Debian.
  }
  for (const pasta of pastas) {
    const caminho = path.join(pasta, nome);
    if (existsSync(caminho)) return caminho;
  }
  return nome;
}

describe.skipIf(!TEST_DATABASE_URL)("0030 fail closed sem o papel do worker", () => {
  it("psql --single-transaction aborta com 42704 e não cria seed_item", () => {
    // Papéis são do cluster. Um initdb à parte não tem app_eventos nem app_eventos_worker.
    const dir = mkdtempSync(path.join(tmpdir(), "pg-sem-papel-"));
    const porta = "55440";
    const psqlBin = binario("psql");
    const psql = (arquivo: string) => {
      try {
        execFileSync(psqlBin, ["-h", dir, "-p", porta, "-U", "postgres", "-d", "postgres", "--single-transaction", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-f", arquivo], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
        return "";
      } catch (erro) {
        return erro instanceof Error && "stderr" in erro ? String((erro as { stderr?: string }).stderr) : "";
      }
    };
    let subiu = false;
    try {
      execFileSync(binario("initdb"), ["-D", dir, "--auth=trust", "--username=postgres", "--no-instructions"], { stdio: "ignore" });
      execFileSync(binario("pg_ctl"), ["-D", dir, "-o", `-p ${porta} -k ${dir} -c listen_addresses=127.0.0.1`, "-l", path.join(dir, "log"), "start"], { stdio: "ignore" });
      subiu = true;
      execFileSync(binario("pg_isready"), ["-h", "127.0.0.1", "-p", porta]);
      const up = psql(MIGRACAO);
      expect(up).toMatch(/42704|0030 abortada/);
      const down = psql(DOWN);
      expect(down).toMatch(/42704|down da 0030 abortado/);
      const tabela = execFileSync(psqlBin, ["-h", dir, "-p", porta, "-U", "postgres", "-d", "postgres", "-tAc", "select coalesce(to_regclass('eventos.seed_item')::text, '')"], { encoding: "utf8" });
      expect(tabela.trim()).toBe("");
    } finally {
      if (subiu) execFileSync(binario("pg_ctl"), ["-D", dir, "stop", "-m", "immediate"], { stdio: "ignore" });
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
