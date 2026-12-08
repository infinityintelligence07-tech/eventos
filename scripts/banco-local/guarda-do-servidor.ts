import { Client, type ClientBase } from "pg";

import {
  exigirNomeDeBanco,
  marcadorGravadoAceito,
  mesmoClusterEBanco,
  MENSAGEM_DE_PAPEL_SUPABASE,
  MENSAGEM_DO_SERVIDOR,
  origemComparavel,
  PAPEL_DA_ORIGEM,
  PAPEIS_DE_SUPABASE,
} from "@/core/db/copia-segura";

export type MarcadorNoCatalogo = { oid: string; marcador: string | null };

export type IdentificadorDoCluster = { metodo: "sistema" | "endereco"; id: string };

const SQL_DO_MARCADOR = `
  SELECT d.oid::text AS oid,
         (SELECT pg_catalog.substr(item, pg_catalog.length('eventos.ambiente=') + 1)
            FROM pg_catalog.pg_db_role_setting configuracao,
                 pg_catalog.unnest(configuracao.setconfig) item
           WHERE configuracao.setrole = 0
             AND configuracao.setdatabase = d.oid
             AND pg_catalog.starts_with(item, 'eventos.ambiente=')
           LIMIT 1) AS marcador
    FROM pg_catalog.pg_database d
   WHERE d.datname = $1
`;

function codigoPg(erro: unknown): string | null {
  if (typeof erro === "object" && erro !== null && "code" in erro && typeof erro.code === "string") return erro.code;
  return null;
}

/** Marcador do banco pedido, no catálogo. Nulo = o banco não existe. Nunca lê current_setting. */
export async function lerMarcadorDoCatalogo(cliente: ClientBase, nome: string): Promise<MarcadorNoCatalogo | null> {
  exigirNomeDeBanco(nome);
  const lido = await cliente.query<{ oid: string; marcador: string | null }>(SQL_DO_MARCADOR, [nome]);
  const linha = lido.rows[0];
  if (!linha) return null;
  return { oid: linha.oid, marcador: linha.marcador };
}

/** Prova positiva do servidor: o banco de manutenção postgres tem o marcador. Sem ele, nada é escrito. */
export async function exigirMarcadorDoServidor(cliente: ClientBase): Promise<MarcadorNoCatalogo> {
  const servidor = await lerMarcadorDoCatalogo(cliente, "postgres");
  if (!servidor || !marcadorGravadoAceito(servidor.marcador)) throw new Error(MENSAGEM_DO_SERVIDOR);
  return servidor;
}

export async function exigirSemPapeisDeSupabase(cliente: ClientBase): Promise<void> {
  const lido = await cliente.query<{ rolname: string }>(
    "SELECT rolname FROM pg_catalog.pg_roles WHERE rolname = ANY($1::text[])",
    [[...PAPEIS_DE_SUPABASE]],
  );
  if (lido.rows.length > 0) throw new Error(MENSAGEM_DE_PAPEL_SUPABASE);
}

/** system_identifier quando o papel pode; senão o endereço em que esta sessão entrou. */
export async function identificadorDoCluster(cliente: ClientBase, metodo?: IdentificadorDoCluster["metodo"]): Promise<IdentificadorDoCluster> {
  if (metodo !== "endereco") {
    try {
      const lido = await cliente.query<{ id: string }>("SELECT system_identifier::text AS id FROM pg_catalog.pg_control_system()");
      const id = lido.rows[0]?.id;
      if (id) return { metodo: "sistema", id };
    } catch (erro: unknown) {
      if (codigoPg(erro) !== "42501" && codigoPg(erro) !== "42883") {
        throw new Error("Recusado: não foi possível identificar o servidor. Nada foi alterado.");
      }
    }
  }
  const lido = await cliente.query<{ id: string }>(
    "SELECT coalesce(pg_catalog.inet_server_addr()::text, '') || ':' || pg_catalog.inet_server_port()::text AS id",
  );
  const id = lido.rows[0]?.id ?? "";
  if (!id || id.startsWith(":")) throw new Error("Recusado: não foi possível identificar o servidor. Nada foi alterado.");
  return { metodo: "endereco", id };
}

/** Roda um comando cujo nome de banco já passou por format('%I'). */
export async function executarComIdentificador(cliente: Client, modelo: string, nomes: readonly string[]): Promise<void> {
  for (const nome of nomes) exigirNomeDeBanco(nome);
  const parametros = nomes.map((_, indice) => `$${indice + 2}::text`).join(", ");
  const pronto = await cliente.query<{ comando: string }>(`SELECT format($1::text, ${parametros}) AS comando`, [modelo, ...nomes]);
  const comando = pronto.rows[0]?.comando;
  if (!comando || nomes.some((nome) => !comando.includes(nome))) throw new Error("Recusado: não consegui citar o nome do banco.");
  await cliente.query(comando);
}

export async function gravarMarcadorDoBanco(cliente: Client, nome: string, marcador: "local" | "teste"): Promise<void> {
  const valor = marcador === "teste" ? "teste" : "local";
  await executarComIdentificador(cliente, `ALTER DATABASE %I SET eventos.ambiente = '${valor}'`, [nome]);
}

/** Mesmo system_identifier (ou o mesmo endereço, se o papel da origem não lê pg_control_system) e o mesmo banco. */
export async function recusarSeMesmoCluster(urlOrigem: string, admin: ClientBase, bancoDestino: string): Promise<void> {
  const origem = new Client({ connectionString: urlOrigem, application_name: "eventos-banco-local (leitura)" });
  await origem.connect();
  try {
    const papel = await origem.query<{ papel: string }>("SELECT current_user AS papel");
    const atual = papel.rows[0]?.papel ?? "";
    if (atual !== PAPEL_DA_ORIGEM) {
      throw new Error("Recusado: a origem não está no papel app_eventos_copia. Nenhum dado foi lido.");
    }
    const idOrigem = await identificadorDoCluster(origem);
    const idDestino = await identificadorDoCluster(admin, idOrigem.metodo);
    const bancoOrigem = origemComparavel(urlOrigem).banco;
    if (mesmoClusterEBanco({ identificador: idOrigem.id, banco: bancoOrigem }, { identificador: idDestino.id, banco: bancoDestino })) {
      throw new Error("Recusado: a origem e o destino são o mesmo banco neste servidor. Nada foi alterado.");
    }
  } finally {
    await origem.end();
  }
}

export async function revalidarDestino(cliente: ClientBase, nome: string, inicial: MarcadorNoCatalogo | null): Promise<void> {
  const atual = await lerMarcadorDoCatalogo(cliente, nome);
  if (inicial === null) {
    if (atual) throw new Error("Recusado: o banco de destino apareceu depois da primeira leitura. Ele não foi apagado.");
    return;
  }
  if (!atual || atual.oid !== inicial.oid || !marcadorGravadoAceito(atual.marcador)) {
    throw new Error("Recusado: o oid ou o marcador do destino mudou desde a primeira leitura. Ele não foi apagado.");
  }
}

export async function revalidarNovo(cliente: ClientBase, nome: string, oid: string): Promise<void> {
  const atual = await lerMarcadorDoCatalogo(cliente, nome);
  if (!atual || atual.oid !== oid || !marcadorGravadoAceito(atual.marcador)) {
    throw new Error("Recusado: o banco novo não é mais o desta execução.");
  }
}

/** Só apaga o _novo se o oid ainda é o que esta execução criou. */
export async function descartarNovoSeForNosso(cliente: Client, nome: string, oid: string): Promise<void> {
  const atual = await lerMarcadorDoCatalogo(cliente, nome);
  if (atual?.oid === oid) await executarComIdentificador(cliente, "DROP DATABASE IF EXISTS %I WITH (FORCE)", [nome]);
}
