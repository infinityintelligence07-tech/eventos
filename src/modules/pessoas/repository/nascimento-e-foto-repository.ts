import type { PoolClient } from "pg";

import type { Db, Executor } from "@/core/db/database";

import type { LinhaDeNascimentoEFoto } from "../domain/nascimento-e-foto";
import type { UsuarioIdDaSessao } from "../domain/usuario-da-sessao";

// Único módulo do servidor que grava app.usuario_id. Dois comandos, na mesma transação explícita,
// com $1 (nunca interpolado) e is_local true: o valor morre no COMMIT e não vaza no pool.
// O SELECT da função não entra no mesmo statement.

export const COMANDO_DO_USUARIO = "select pg_catalog.set_config('app.usuario_id', $1, true)";
export const COMANDO_DA_FUNCAO = "select data_nascimento::text as data_nascimento, foto from core.meu_nascimento_e_foto()";

type SessaoComCliente = { session: { client: PoolClient } };

function clienteDaTransacao(tx: Executor): PoolClient {
  const cliente = (tx as unknown as SessaoComCliente).session?.client;
  if (!cliente || typeof cliente.query !== "function") throw new Error("transação sem cliente");
  return cliente;
}

/** 0 linhas = nulo. Erro (função ausente, permissão) sobe para o serviço fechar. */
export async function lerMeuNascimentoEFoto(db: Db, usuarioId: UsuarioIdDaSessao): Promise<LinhaDeNascimentoEFoto | null> {
  return db.transaction(async (tx) => {
    const cliente = clienteDaTransacao(tx);
    await cliente.query(COMANDO_DO_USUARIO, [usuarioId]);
    const resultado = await cliente.query(COMANDO_DA_FUNCAO);
    const linha = resultado.rows[0] as { data_nascimento: string | null; foto: string | null } | undefined;
    return linha ? { dataNascimento: linha.data_nascimento, foto: linha.foto } : null;
  });
}
