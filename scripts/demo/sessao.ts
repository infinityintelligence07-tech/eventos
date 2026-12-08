import { Client } from "pg";

import { conexaoSemDesvio } from "@/core/config/banco-local";
import {
  type AlvoDoComando,
  COMENTARIO_DE_PRODUCAO,
  comentarioConfere,
  conferirUrl,
  PAPEL_DO_SEED,
  PAPEL_MARCADOR,
  RecusaDaGuarda,
} from "@/modules/demo-seed";

export type OpcoesDeConexao = {
  url: string;
  alvo: AlvoDoComando;
  refDigitada?: string;
};

export function semSegredo(mensagem: string, url: string): string {
  let limpa = mensagem.split(url).join("(url)");
  try {
    const senha = new URL(url).password;
    if (senha) limpa = limpa.split(decodeURIComponent(senha)).join("***").split(senha).join("***");
  } catch {
    // URL inválida: a guarda já recusou, ou a mensagem não carrega senha.
  }
  return limpa;
}

/** Recusa antes de abrir o socket. Produção exige ref, host e usuário; local exige loopback. */
export function guardaAntesDeConectar(opcoes: OpcoesDeConexao): { host: string; usuario: string } {
  const conexao = conexaoSemDesvio(opcoes.url);
  if (!conexao) throw new RecusaDaGuarda("url-invalida");
  const motivo = conferirUrl({ alvo: opcoes.alvo, refDigitada: opcoes.refDigitada, host: conexao.host, usuario: conexao.usuario });
  if (motivo) throw new RecusaDaGuarda(motivo);
  return { host: conexao.host, usuario: conexao.usuario };
}

export async function conectar(opcoes: OpcoesDeConexao): Promise<Client> {
  const esperado = guardaAntesDeConectar(opcoes);
  const cliente = new Client({ connectionString: opcoes.url, application_name: "eventos-demo-seed" });
  await cliente.connect();
  try {
    const sessao = await cliente.query<{ usuario: string }>("select current_user as usuario");
    const usuario = sessao.rows[0]?.usuario ?? "";
    if (opcoes.alvo === "producao" && usuario !== esperado.usuario && !usuario.includes(esperado.usuario)) {
      throw new RecusaDaGuarda("role-errado");
    }
    if (opcoes.alvo === "producao") await exigirComentarioDeProducao(cliente);
    return cliente;
  } catch (erro) {
    await cliente.end().catch(() => undefined);
    throw erro;
  }
}

export async function comentarioDoPapel(cliente: Client): Promise<string | null> {
  const lido = await cliente.query<{ comentario: string | null }>(
    "select pg_catalog.shobj_description(r.oid, 'pg_authid') as comentario from pg_catalog.pg_roles r where r.rolname = $1",
    [PAPEL_MARCADOR],
  );
  return lido.rows[0]?.comentario ?? null;
}

export async function exigirComentarioDeProducao(cliente: Client): Promise<void> {
  if (!comentarioConfere(await comentarioDoPapel(cliente))) throw new RecusaDaGuarda("comentario-errado");
}

export async function transacaoDoSeed<T>(cliente: Client, trabalho: () => Promise<T>): Promise<T> {
  await cliente.query("BEGIN");
  try {
    await cliente.query(`SET LOCAL ROLE ${PAPEL_DO_SEED}`);
    await cliente.query("SET LOCAL lock_timeout = '5s'");
    await cliente.query("SET LOCAL statement_timeout = '60s'");
    const resultado = await trabalho();
    await cliente.query("COMMIT");
    return resultado;
  } catch (erro) {
    await cliente.query("ROLLBACK");
    throw erro;
  }
}

export { COMENTARIO_DE_PRODUCAO };
