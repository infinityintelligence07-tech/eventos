import { sql, TransactionRollbackError } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { verificarAmbiente } from "@/core/ambiente";
import { criarDb, type Db } from "@/core/db/database";
import { type BancoDeTeste, criarBancoDeTeste, TEST_DATABASE_URL } from "@/test/banco";
import { lerCredenciaisLocais, urlLocal } from "@/test/credenciais-locais";

import { criarGuardaDeEscrita, marcadorDoBanco } from "../banco";
import { EscritaDesligadaError } from "../erros";

// Guarda do modo PRODUCAO contra um servidor de verdade, com o papel app_eventos da migration 0005.
// O marcador `producao` vai em ALTER ROLE … IN DATABASE <banco de teste>: some com o banco e não toca no
// app_eventos do banco local. O papel é o do login (session_user): precisa da senha do app_eventos do banco local.
const credenciais = lerCredenciaisLocais();

export const MENSAGEM_APP_EVENTOS_SEM_LOGIN = "app_eventos sem LOGIN no ambiente de teste; pulando";

export type DecisaoDoLoginDoApp = "seguir" | "pular" | "falhar";

/** `false` em rolcanlogin, ou 28P01 ao conectar. Outro código de erro não é este caso. */
export function motivoParaPularLoginDoApp(entrada: { rolcanlogin: boolean | null; codigo: string | null }): string | null {
  if (entrada.rolcanlogin === false || entrada.codigo === "28P01") return MENSAGEM_APP_EVENTOS_SEM_LOGIN;
  return null;
}

/** Fora do CI, sem LOGIN ou 28P01 pula. No CI (`ci: true`) o mesmo caso falha: a guarda não pode ser pulada. */
export function decisaoDoLoginDoApp(entrada: { rolcanlogin: boolean | null; codigo: string | null; ci: boolean }): DecisaoDoLoginDoApp {
  if (!motivoParaPularLoginDoApp(entrada)) return "seguir";
  return entrada.ci ? "falhar" : "pular";
}

function codigoDoErro(erro: unknown): string | null {
  let atual: unknown = erro;
  for (let profundidade = 0; profundidade < 5 && atual != null; profundidade += 1) {
    if (typeof atual === "object" && "code" in atual && typeof atual.code === "string") return atual.code;
    atual = atual instanceof Error ? atual.cause : null;
  }
  return null;
}

describe("login do app_eventos no teste de produção", () => {
  it("pula só sem LOGIN ou com senha recusada (28P01)", () => {
    expect(motivoParaPularLoginDoApp({ rolcanlogin: false, codigo: null })).toBe(MENSAGEM_APP_EVENTOS_SEM_LOGIN);
    expect(motivoParaPularLoginDoApp({ rolcanlogin: true, codigo: "28P01" })).toBe(MENSAGEM_APP_EVENTOS_SEM_LOGIN);
    expect(motivoParaPularLoginDoApp({ rolcanlogin: true, codigo: "23505" })).toBeNull();
    expect(motivoParaPularLoginDoApp({ rolcanlogin: true, codigo: "28000" })).toBeNull();
    expect(motivoParaPularLoginDoApp({ rolcanlogin: true, codigo: null })).toBeNull();
  });

  it("no CI, sem LOGIN ou 28P01 falha em vez de pular", () => {
    expect(decisaoDoLoginDoApp({ rolcanlogin: false, codigo: null, ci: true })).toBe("falhar");
    expect(decisaoDoLoginDoApp({ rolcanlogin: true, codigo: "28P01", ci: true })).toBe("falhar");
    expect(decisaoDoLoginDoApp({ rolcanlogin: false, codigo: null, ci: false })).toBe("pular");
    expect(decisaoDoLoginDoApp({ rolcanlogin: true, codigo: "28P01", ci: false })).toBe("pular");
    expect(decisaoDoLoginDoApp({ rolcanlogin: true, codigo: null, ci: true })).toBe("seguir");
    expect(decisaoDoLoginDoApp({ rolcanlogin: true, codigo: "23505", ci: true })).toBe("seguir");
  });
});

const emCi = process.env.CI === "true";

describe.skipIf(!TEST_DATABASE_URL || (!credenciais && !emCi))("guarda do modo PRODUCAO no banco", () => {
  let banco: BancoDeTeste;
  let nome: string;
  let semLogin = "";
  const pools: Pool[] = [];
  const conexoes = {} as Record<"app" | "papelPelaUrl", Db>;
  const sessao = { usuarioId: "u", pessoaId: null, origem: "SESSAO" as const };

  function exigeLogin(ctx: { skip: (nota?: string) => void }) {
    if (!semLogin) return;
    const decisao = decisaoDoLoginDoApp({ rolcanlogin: false, codigo: null, ci: emCi });
    if (decisao === "falhar") throw new Error(semLogin);
    ctx.skip(semLogin);
  }

  const conectar = (url: string): Db => {
    const { db, pool } = criarDb(url, "eventos-teste-producao", { max: 1 });
    pools.push(pool);
    return db;
  };
  const ler = (db: Db, papel?: string) => async () =>
    db.transaction(async (tx) => {
      if (papel) await tx.execute(sql.raw(`set local role ${papel}`));
      return marcadorDoBanco(tx);
    });
  const guarda = (servidor: ReturnType<typeof ler>) =>
    criarGuardaDeEscrita({
      ambiente: () => ({ liberada: true, modo: "PRODUCAO" }),
      banco: async () => conexoes.app,
      servidor,
      portaEsperada: () => null,
    });

  beforeAll(async () => {
    banco = await criarBancoDeTeste();
    nome = ((await banco.sql("select current_database() as nome")) as [{ nome: string }])[0].nome;
    const papel = ((await banco.sql(`select rolcanlogin from pg_roles where rolname = 'app_eventos'`)) as [{ rolcanlogin: boolean }])[0];
    const decisaoPapel = decisaoDoLoginDoApp({ rolcanlogin: papel?.rolcanlogin ?? null, codigo: null, ci: emCi });
    if (decisaoPapel !== "seguir") {
      semLogin = MENSAGEM_APP_EVENTOS_SEM_LOGIN;
      return;
    }
    try {
      conexoes.app = conectar(urlLocal("app_eventos", credenciais!.app_eventos, nome));
      await conexoes.app.execute(sql`select 1`);
      const papelPelaUrl = new URL(TEST_DATABASE_URL!);
      papelPelaUrl.pathname = `/${nome}`;
      papelPelaUrl.searchParams.set("options", "-c role=app_eventos");
      conexoes.papelPelaUrl = conectar(papelPelaUrl.toString());
      await conexoes.papelPelaUrl.execute(sql`select 1`);
    } catch (erro: unknown) {
      const decisaoSenha = decisaoDoLoginDoApp({ rolcanlogin: true, codigo: codigoDoErro(erro), ci: emCi });
      if (decisaoSenha === "seguir") throw erro;
      semLogin = MENSAGEM_APP_EVENTOS_SEM_LOGIN;
    }
  }, 60_000);

  afterAll(async () => {
    await Promise.all(pools.map((pool) => pool.end()));
    await banco?.encerrar();
  });

  it("app_eventos lê o catálogo da guarda (pg_db_role_setting, pg_roles) sem ser superusuário", async (ctx) => {
    exigeLogin(ctx);
    await expect(ler(conexoes.app)()).resolves.toMatchObject({ papel: "app_eventos", marcador: null, marcadorDoPapel: null });
  });

  it("sem o marcador producao no papel: recusa", async (ctx) => {
    exigeLogin(ctx);
    await expect(guarda(ler(conexoes.app)).situacao(sessao)).resolves.toMatchObject({ liberada: false, trava: "MARCADOR_NO_PAPEL" });
  });

  it("login diferente de app_eventos recusa, mesmo virando app_eventos por SET ROLE ou options=-c role=app_eventos", async (ctx) => {
    exigeLogin(ctx);
    await banco.sql(`alter role app_eventos in database ${nome} set eventos.ambiente = 'producao'`);
    const recusada = { liberada: false, trava: "PAPEL_DE_ESCRITA" };
    await expect(guarda(ler(banco.db)).situacao(sessao)).resolves.toMatchObject(recusada);
    await expect(guarda(ler(banco.db, "app_eventos")).situacao(sessao)).resolves.toMatchObject(recusada);
    await expect(guarda(ler(banco.db, "app_eventos_leitura")).situacao(sessao)).resolves.toMatchObject(recusada);

    const pelaUrl = await ler(conexoes.papelPelaUrl)();
    expect(pelaUrl).toMatchObject({ papel: "postgres", marcadorDoPapel: null });
    expect(((await conexoes.papelPelaUrl.execute<{ papel: string }>(sql`select current_user::text as papel`)).rows[0])?.papel).toBe("app_eventos");
    await expect(guarda(ler(conexoes.papelPelaUrl)).situacao(sessao)).resolves.toMatchObject(recusada);
  });

  it("a URL de escrita com options, host ou hostaddr é recusada já no ambiente", () => {
    const ambiente = {
      NODE_ENV: "production" as const,
      EVENTOS_ESCRITA: "producao" as const,
      DATABASE_URL: "postgresql://leitura:x@db.exemplo.com/postgres",
      DATABASE_URL_LEITURA: "postgresql://app_eventos_leitura:z@db.exemplo.com:6543/postgres",
    };
    for (const desvio of ["options=-c%20role%3Dapp_eventos", "OPTIONS=-c%20role%3Dapp_eventos", "host=outro.exemplo.com", "hostaddr=10.0.0.5"]) {
      expect(verificarAmbiente({ ...ambiente, DATABASE_URL_ESCRITA: `postgresql://postgres:y@db.exemplo.com/postgres?${desvio}` })).toMatchObject({
        liberada: false,
        trava: "PAPEL_DE_ESCRITA",
      });
    }
    expect(verificarAmbiente({ ...ambiente, DATABASE_URL_ESCRITA: "postgresql://app_eventos:y@db.exemplo.com:6543/postgres?sslmode=require" })).toEqual({
      liberada: true,
      modo: "PRODUCAO",
    });
  });

  it("app_eventos com o marcador producao: libera para ator de sessão; ator LOCAL recusa", async (ctx) => {
    exigeLogin(ctx);
    const liberada = guarda(ler(conexoes.app));
    await expect(liberada.situacao(sessao)).resolves.toEqual({ liberada: true, modo: "PRODUCAO" });
    await expect(liberada.bancoParaEscrita({ ...sessao, origem: "LOCAL" })).rejects.toBeInstanceOf(EscritaDesligadaError);
  });

  it("com o marcador local também no banco: recusa (não é a produção)", async (ctx) => {
    exigeLogin(ctx);
    await banco.sql(`alter database ${nome} set eventos.ambiente = 'local'`);
    await expect(guarda(ler(conexoes.app)).situacao(sessao)).resolves.toMatchObject({ liberada: false, trava: "MARCADOR_NO_PAPEL" });
  });

  it("marcador no comentário do papel (Supabase), só se for exatamente eventos.ambiente=<valor>", async () => {
    // Comentário de papel vale para o cluster todo: grava no papel do login desta conexão (postgres), dentro de uma
    // transação desfeita no fim, para não tocar no app_eventos do banco local nem em outros testes.
    const lerComentario = async (comentario: string) => {
      let lida: Awaited<ReturnType<typeof marcadorDoBanco>> | undefined;
      await banco.db
        .transaction(async (tx) => {
          await tx.execute(sql.raw(`comment on role postgres is '${comentario}'`));
          lida = await marcadorDoBanco(tx);
          tx.rollback();
        })
        .catch((erro: unknown) => {
          if (!(erro instanceof TransactionRollbackError)) throw erro;
        });
      return lida!;
    };
    expect((await lerComentario("eventos.ambiente=producao")).marcadorDoPapel).toBe("producao");
    expect((await lerComentario("papel do app; eventos.ambiente=producao")).marcadorDoPapel).toBeNull();
    expect((await lerComentario("eventos.ambiente=producao; outro")).marcadorDoPapel).toBeNull();
    expect((await ler(banco.db)()).marcadorDoPapel).toBeNull();
  });

  it("SET de sessão não cria o marcador do papel", async (ctx) => {
    exigeLogin(ctx);
    await banco.sql(`alter role app_eventos in database ${nome} reset eventos.ambiente`);
    const leitura = await conexoes.app.transaction(async (tx) => {
      await tx.execute(sql`set local eventos.ambiente = 'producao'`);
      return marcadorDoBanco(tx);
    });
    expect(leitura.marcadorDoPapel).toBeNull();
  });
});
