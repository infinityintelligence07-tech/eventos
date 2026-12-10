import type { BancoDeTeste } from "@/test/banco";

type Sql = (texto: string, params?: unknown[]) => Promise<unknown>;

/** Ator fixo do cluster de teste. O comentário do papel é um só; os dois arquivos de teste usam o mesmo uuid. */
export const ATOR_DO_TESTE = "00000000-0000-4000-8000-00000000a7e0";

/** Senha só do Postgres local. Não é credencial de produção. */
export const SENHA_DA_SESSAO_DE_TESTE = "seed-teste-local";

/**
 * Sessão sem superusuário, BYPASSRLS nem CREATEROLE, membro de app_eventos_seed.
 * O papel do seed continua NOLOGIN: a 0030 aborta se ele nascer com LOGIN, e o papel é do cluster.
 */
async function tentarDeNovo(trabalho: () => Promise<void>): Promise<void> {
  for (let tentativa = 0; tentativa < 6; tentativa += 1) {
    try {
      await trabalho();
      return;
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : String(erro);
      if (!mensagem.includes("tuple concurrently updated") || tentativa === 5) throw erro;
      await new Promise((resolver) => setTimeout(resolver, 25 * (tentativa + 1)));
    }
  }
}

export async function prepararSessaoDoSeed(sql: Sql, ator = ATOR_DO_TESTE): Promise<void> {
  await tentarDeNovo(async () => {
    await sql(`do $$ begin
      if not exists (select 1 from pg_catalog.pg_roles where rolname = 'eventos_seed_sessao') then
        create role eventos_seed_sessao login password '${SENHA_DA_SESSAO_DE_TESTE}' nosuperuser nobypassrls nocreaterole nocreatedb;
      end if;
    end $$`);
    await sql(
      `alter role eventos_seed_sessao with login password '${SENHA_DA_SESSAO_DE_TESTE}' nosuperuser nobypassrls nocreaterole nocreatedb`,
    );
    await sql("grant app_eventos_seed to eventos_seed_sessao");
    await sql(`comment on role app_eventos_seed is 'ator=${ator}'`);
  });
}

export function urlDaSessaoDoSeed(adminUrl: string, banco: string): string {
  const url = new URL(adminUrl);
  url.username = "eventos_seed_sessao";
  url.password = SENHA_DA_SESSAO_DE_TESTE;
  url.pathname = `/${banco}`;
  return url.toString();
}

export async function marcarBanco(sql: Sql, valor: "local" | "teste" | "producao" | null): Promise<void> {
  const nome = ((await sql("select current_database() as nome")) as { nome: string }[])[0]!.nome;
  if (valor === null) await sql(`alter database ${nome} reset eventos.ambiente`);
  else await sql(`alter database ${nome} set eventos.ambiente = '${valor}'`);
}

export async function marcarPrecheckEAmbiente(banco: Pick<BancoDeTeste, "sql">): Promise<void> {
  await prepararSessaoDoSeed(banco.sql);
  await marcarBanco(banco.sql, "local");
}
