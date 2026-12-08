import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, type QueryResult } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { type Db, schema } from "@/core/db/database";
import { transacaoNoBanco } from "@/fluxos/_base/banco";
import { salvarMeuCadastro, type StaffDaSessao, staffDaIdentidade } from "@/fluxos/pessoas";
import { criarRepositorioColaboradores, meuCadastroSchema, planoDoColaborador } from "@/modules/pessoas";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";

// O mock do Vitest é içado: transacaoNoBanco fica no topo e a fábrica só aponta para o banco do teste.
const bancos = vi.hoisted(() => ({ leitura: null as Db | null, escrita: null as Db | null }));

vi.mock("@/fluxos/_base", async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  return {
    ...original,
    bancoParaLeitura: async () => bancos.leitura!,
    transacao: async (_ator: unknown, trabalho: (tx: never) => Promise<unknown>) => transacaoNoBanco(bancos.escrita!, trabalho as never),
  };
});
vi.mock("@/core/integrations/localizacao/localizacao", () => ({
  localizarEndereco: async () => null,
  localizarCep: async () => null,
}));

// O save da tela roda como app_eventos. O job legado escreve como o dono (DATABASE_URL / postgres).
const NOME_SAVE = "teste-save-meu-cadastro";
const NOME_JOB = "teste-job-colaborador";
const PRAZO_MS = 8_000;
const AGORA_SAVE = new Date("2026-12-08T18:00:00.000Z");
const AGORA_JOB = new Date("2026-12-08T18:05:00.000Z");

type Pausa = { depois(texto: string): Promise<void>; liberar(): void };
type Lado = PromiseSettledResult<unknown>;

function criarPausa(quando: (texto: string) => boolean): Pausa {
  let armada = false;
  let solta = false;
  let seguir = () => {};
  const espera = new Promise<void>((resolver) => {
    seguir = resolver;
  });
  return {
    async depois(texto) {
      if (armada || solta || !quando(texto)) return;
      armada = true;
      await espera;
    },
    liberar() {
      solta = true;
      seguir();
    },
  };
}

function textoDe(config: unknown): string {
  if (typeof config === "string") return config;
  if (typeof config === "object" && config !== null && "text" in config && typeof config.text === "string") return config.text;
  return "";
}

function codigoDe(erro: unknown): string | undefined {
  const vistos = new Set<unknown>();
  let atual: unknown = erro;
  while (atual && typeof atual === "object" && !vistos.has(atual)) {
    vistos.add(atual);
    const codigo = (atual as { code?: unknown }).code;
    if (typeof codigo === "string" && /^[0-9A-Z]{5}$/.test(codigo)) return codigo;
    atual = atual instanceof Error ? atual.cause : (atual as { cause?: unknown }).cause;
  }
  return undefined;
}

function desfecho(lado: Lado): string {
  if (lado.status === "fulfilled") return "ok";
  return codigoDe(lado.reason) ?? "sem-codigo";
}

describe.skipIf(!TEST_DATABASE_URL)("Meu cadastro × salvarColaborador na mesma pessoa", () => {
  let teste: BancoDeTeste;
  let url = "";
  let staff: StaffDaSessao;
  let semLogin: StaffDaSessao;
  let troca: StaffDaSessao;
  let usuarioDepoisId = "";
  let djId = "";
  let pausaSave: Pausa | null = null;
  let pausaJob: Pausa | null = null;
  let save: Client | null = null;
  let job: Client | null = null;
  const pendentes: Promise<unknown>[] = [];
  let falhaSave: unknown;
  let falhaJob: unknown;

  const um = async (texto: string, params: unknown[] = []) => ((await teste.sql(texto, params)) as Record<string, unknown>[])[0]!;

  beforeAll(async () => {
    teste = await criarBancoDeTeste();
    const nome = (await um("select current_database() as nome")).nome as string;
    const base = new URL(TEST_DATABASE_URL!);
    base.pathname = `/${nome}`;
    url = base.toString();
    await teste.sql(`insert into core.polo (codigo, nome) values ('CPS', 'Campinas')`);
    bancos.leitura = teste.db;
    const { id: usuarioId } = (await um(`insert into core.usuario (email, ativo) values ('ana.trava@exemplo.test', true) returning id`)) as { id: string };
    const { id: pessoaId } = (await um(
      `insert into core.pessoa (usuario_id, nome_completo, email, ativo) values ($1, 'Ana Trava', 'ana.trava@exemplo.test', true) returning id`,
      [usuarioId],
    )) as { id: string };
    await teste.sql(`insert into eventos.pessoa_evento (pessoa_id, iam_control_user_id) values ($1, 77)`, [pessoaId]);
    const { id: usuarioSemLogin } = (await um(`insert into core.usuario (email, ativo) values ('bia.sem-login@exemplo.test', true) returning id`)) as { id: string };
    const { id: pessoaSemLogin } = (await um(
      `insert into core.pessoa (usuario_id, nome_completo, email, ativo) values ($1, 'Bia Antiga', 'bia.sem-login@exemplo.test', true) returning id`,
      [usuarioSemLogin],
    )) as { id: string };
    await teste.sql(`insert into eventos.pessoa_evento (pessoa_id, iam_control_user_id) values ($1, 88)`, [pessoaSemLogin]);
    const { id: usuarioAntes } = (await um(`insert into core.usuario (email, ativo) values ('caio.antes@exemplo.test', true) returning id`)) as { id: string };
    const criadoDepois = (await um(`insert into core.usuario (email, ativo) values ('caio.depois@exemplo.test', true) returning id`)) as { id: string };
    usuarioDepoisId = criadoDepois.id;
    const { id: pessoaTroca } = (await um(
      `insert into core.pessoa (usuario_id, nome_completo, email, ativo) values ($1, 'Caio Antes', 'caio.antes@exemplo.test', true) returning id`,
      [usuarioAntes],
    )) as { id: string };
    await teste.sql(`insert into eventos.pessoa_evento (pessoa_id, iam_control_user_id) values ($1, 99)`, [pessoaTroca]);
    djId = (await um(`select id from eventos.funcao where codigo = 'DJ'`)).id as string;
    staff = (await staffDaIdentidade({ email: "ana.trava@exemplo.test" }))!;
    semLogin = (await staffDaIdentidade({ email: "bia.sem-login@exemplo.test" }))!;
    troca = (await staffDaIdentidade({ email: "caio.antes@exemplo.test" }))!;
    await teste.sql(`update core.pessoa set usuario_id = null where id = $1`, [semLogin.pessoaId]);
  }, 60_000);

  afterEach(async () => {
    pausaSave?.liberar();
    pausaJob?.liberar();
    await Promise.allSettled(pendentes);
    await save?.end().catch(() => undefined);
    await job?.end().catch(() => undefined);
    save = null;
    job = null;
  });

  afterAll(async () => {
    await teste?.encerrar();
  });

  async function abrir(nome: string, papel?: "app_eventos"): Promise<{ cliente: Client; db: Db }> {
    const cliente = new Client({
      connectionString: url,
      application_name: nome,
      ...(papel ? { options: `-c role=${papel}` } : {}),
    });
    await cliente.connect();
    await cliente.query("SET lock_timeout = '8s'");
    await cliente.query("SET statement_timeout = '12s'");
    return { cliente, db: drizzle({ client: cliente, schema }) };
  }

  function segurar(cliente: Client, pausa: Pausa): void {
    const original = cliente.query.bind(cliente) as (...args: unknown[]) => Promise<QueryResult>;
    cliente.query = (async (...args: unknown[]) => {
      const valor = await original(...args);
      await pausa.depois(textoDe(args[0]));
      return valor;
    }) as typeof cliente.query;
  }

  async function ateQue(prova: () => Promise<boolean>, descricao: string): Promise<void> {
    const limite = Date.now() + PRAZO_MS;
    while (Date.now() < limite) {
      if (falhaSave) throw falhaSave;
      if (falhaJob) throw falhaJob;
      if (await prova()) return;
      // Cede o laço para a outra conexão avançar. O prazo é o relógio, sem espera fixa.
      await new Promise((resolver) => setImmediate(resolver));
    }
    const atividade = await teste.sql(
      `select application_name, state, wait_event_type, left(query, 180) as query
         from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()`,
    );
    throw new Error(`tempo esgotado: ${descricao} ${JSON.stringify(atividade)}`);
  }

  function vigiar(promessa: Promise<unknown>, guardar: (erro: unknown) => void): Promise<unknown> {
    const vigiada = promessa.then(
      (valor) => valor,
      (erro: unknown) => {
        guardar(erro);
        throw erro;
      },
    );
    pendentes.push(vigiada);
    return vigiada;
  }

  async function saveSegurouPessoaEvento(): Promise<boolean> {
    const linhas = (await teste.sql(
      `select 1
         from pg_stat_activity a
         join pg_locks l on l.pid = a.pid and l.granted and l.relation = 'eventos.pessoa_evento'::regclass
        where a.datname = current_database()
          and a.application_name = $1
          and a.state = 'idle in transaction'
          and a.query ilike '%pessoa_evento%'
          and a.query ilike '%for update%'`,
      [NOME_SAVE],
    )) as unknown[];
    return linhas.length > 0;
  }

  async function jobSegurouPessoa(): Promise<boolean> {
    const linhas = (await teste.sql(
      `select 1
         from pg_stat_activity a
         join pg_locks l on l.pid = a.pid and l.granted and l.relation = 'core.pessoa'::regclass
        where a.datname = current_database()
          and a.application_name = $1
          and a.state = 'idle in transaction'
          and a.query ilike '%from core.pessoa%'
          and (a.query ilike '%for no key update%' or a.query ilike '%for update%')`,
      [NOME_JOB],
    )) as unknown[];
    return linhas.length > 0;
  }

  async function jobEsperaOSave(): Promise<boolean> {
    const linhas = (await teste.sql(
      `select 1
         from pg_stat_activity job
         join pg_locks espera on espera.pid = job.pid and not espera.granted
         join pg_stat_activity save on save.pid = any (pg_blocking_pids(job.pid))
        where job.datname = current_database()
          and job.application_name = $1
          and job.wait_event_type = 'Lock'
          and job.query ilike '%pessoa_evento%'
          and save.application_name = $2
          and save.state = 'idle in transaction'
          and exists (
            select 1 from pg_locks segura
             where segura.pid = save.pid
               and segura.granted
               and segura.relation = 'eventos.pessoa_evento'::regclass
          )`,
      [NOME_JOB, NOME_SAVE],
    )) as unknown[];
    return linhas.length > 0;
  }

  async function disputar(alvo: StaffDaSessao, colaborador: { id: number; nome: string; email: string; telefone: string }) {
    pausaSave = criarPausa((texto) => /pessoa_evento/i.test(texto) && /for\s+update/i.test(texto));
    pausaJob = criarPausa((texto) => /from core\.pessoa/i.test(texto) && /for\s+(no\s+key\s+)?update/i.test(texto));
    falhaSave = undefined;
    falhaJob = undefined;

    const ladoSave = await abrir(NOME_SAVE, "app_eventos");
    const ladoJob = await abrir(NOME_JOB);
    save = ladoSave.cliente;
    job = ladoJob.cliente;
    const papelSave = await ladoSave.db.execute<{ papel: string }>(sql`select current_user as papel`);
    const papelJob = await ladoJob.db.execute<{ papel: string }>(sql`select current_user as papel`);
    expect(papelSave.rows[0]?.papel).toBe("app_eventos");
    expect(papelJob.rows[0]?.papel).toBe("postgres");
    segurar(save, pausaSave);
    segurar(job, pausaJob);
    bancos.escrita = ladoSave.db;

    const pedido = meuCadastroSchema.parse({
      poloCodigo: "CPS",
      sexo: "F",
      camisetaModelo: "CAMISETA",
      camisetaTamanho: "M",
      cidade: "Campinas",
      uf: "SP",
      temCarro: "SIM",
      lugares: "3",
      consumoKmL: "11,5",
      funcoes: [djId],
    });
    const gravacao = vigiar(
      salvarMeuCadastro(pedido, alvo, { usuarioId: alvo.usuarioId, pessoaId: alvo.pessoaId, origem: "SESSAO" }, AGORA_SAVE),
      (erro) => {
        falhaSave = erro;
      },
    );
    await ateQue(saveSegurouPessoaEvento, "save segurou pessoa_evento");

    const convertido = planoDoColaborador({
      id: colaborador.id,
      nome: colaborador.nome,
      email: colaborador.email,
      telefone: colaborador.telefone,
      setores: ["EVENTOS"],
      funcoes: ["STAFF"],
      ativo: true,
    });
    if (!convertido.ok) throw new Error(convertido.motivo);
    const sincronizacao = vigiar(criarRepositorioColaboradores(ladoJob.db).salvarColaborador(convertido.plano, AGORA_JOB), (erro) => {
      falhaJob = erro;
    });
    await ateQue(jobSegurouPessoa, "job segurou core.pessoa");

    // O job já tem usuario e pessoa. Solta o job: ele espera pessoa_evento. O save ainda não fez o INSERT do filho.
    pausaJob.liberar();
    await ateQue(jobEsperaOSave, "job esperando pessoa_evento");
    pausaSave.liberar();

    const [resultadoSave, resultadoJob] = await Promise.allSettled([gravacao, sincronizacao]);
    expect(desfecho(resultadoSave)).toBe("ok");
    expect(desfecho(resultadoJob)).toBe("ok");
    expect(resultadoSave.status === "fulfilled" ? resultadoSave.value : null).toEqual({ localizacao: "SEM_ENDERECO" });
    expect(resultadoJob.status === "fulfilled" ? resultadoJob.value : null).toEqual({ acao: "ATUALIZADO", escalavel: true });
  }

  async function estadoFinal(alvo: StaffDaSessao, esperado: { nome: string; telefone: string; iam: number; usuarioId?: string }) {
    const gravado = await um(
      `select p.nome_completo, p.telefone, p.usuario_id, p.ativo,
              pe.sexo, pe.camiseta_modelo, pe.camiseta_tamanho, pe.cidade, pe.uf,
              pe.iam_control_user_id, pe.cadastro_revisado_em, pe.atualizado_em,
              po.codigo as polo, v.lugares, v.consumo_km_l::text as consumo
         from core.pessoa p
         join eventos.pessoa_evento pe on pe.pessoa_id = p.id
         left join core.polo po on po.id = pe.polo_id
         left join eventos.pessoa_veiculo v on v.pessoa_id = p.id
        where p.id = $1`,
      [alvo.pessoaId],
    );
    expect(gravado).toMatchObject({
      nome_completo: esperado.nome,
      telefone: esperado.telefone,
      usuario_id: esperado.usuarioId ?? alvo.usuarioId,
      ativo: true,
      sexo: "F",
      camiseta_modelo: "CAMISETA",
      camiseta_tamanho: "M",
      cidade: "Campinas",
      uf: "SP",
      polo: "CPS",
      lugares: 3,
      consumo: "11.5",
    });
    expect(Number(gravado.iam_control_user_id)).toBe(esperado.iam);
    expect(new Date(gravado.cadastro_revisado_em as string).toISOString()).toBe(AGORA_SAVE.toISOString());
    expect(new Date(gravado.atualizado_em as string).toISOString()).toBe(AGORA_JOB.toISOString());
    expect(
      await teste.sql(
        `select f.codigo, pf.nivel from eventos.pessoa_funcao pf join eventos.funcao f on f.id = pf.funcao_id
          where pf.pessoa_id = $1 order by f.codigo`,
        [alvo.pessoaId],
      ),
    ).toEqual([
      { codigo: "DJ", nivel: "TRAINEE" },
      { codigo: "STAFF", nivel: "HABILITADO" },
    ]);
    expect(await teste.sql(`select acao from eventos.registro_acao where entidade_id = $1`, [alvo.pessoaId])).toEqual([{ acao: "CADASTRO_REVISADO" }]);
  }

  it("D1: pessoa sem usuario_id, achada pelo IAM, as duas transações commitam", async () => {
    expect(await um(`select usuario_id from core.pessoa where id = $1`, [semLogin.pessoaId])).toEqual({ usuario_id: null });
    await disputar(semLogin, { id: 88, nome: "Bia Sem Login", email: "bia.sem-login@exemplo.test", telefone: "11900008888" });
    await estadoFinal(semLogin, { nome: "Bia Sem Login", telefone: "11900008888", iam: 88 });
  }, 25_000);

  it("D2: pessoa já vinculada, as duas transações commitam", async () => {
    await disputar(staff, { id: 77, nome: "Nome Da Sync", email: "ANA.TRAVA@exemplo.test", telefone: "11900007777" });
    await estadoFinal(staff, { nome: "Nome Da Sync", telefone: "11900007777", iam: 77 });
  }, 25_000);

  it("D3: usuario_id troca de um valor para outro, as duas transações commitam", async () => {
    const antes = await um(`select usuario_id from core.pessoa where id = $1`, [troca.pessoaId]);
    expect(antes.usuario_id).toBe(troca.usuarioId);
    expect(antes.usuario_id).not.toBe(usuarioDepoisId);
    await disputar(troca, { id: 99, nome: "Caio Depois", email: "caio.depois@exemplo.test", telefone: "11900009999" });
    await estadoFinal(troca, { nome: "Caio Depois", telefone: "11900009999", iam: 99, usuarioId: usuarioDepoisId });
  }, 25_000);
});
