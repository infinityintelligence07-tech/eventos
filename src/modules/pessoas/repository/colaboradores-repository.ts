import { sql } from "drizzle-orm";

import type { Db, Executor } from "@/core/db/database";

import type { PlanoDoColaborador } from "../domain/colaborador";

// Sincronização dos colaboradores do IAM Control (docs/10, C-mínima).
// O worker não escreve em core.* nem em pessoa_*: uma chamada a eventos.sincronizar_colaborador por colaborador,
// na transação que este repositório já abre, pelo worker.db (WORKER_DATABASE_URL, papel app_eventos_worker, porta 5432
// por causa do LISTEN do pg-boss).
// Assinatura fechada pelo Dados. Corpo, dono e grants vêm depois (migration do Eventos e proposta do GH). Não criar a função aqui.
// O `agora` não entra: a função usa now() do servidor.
// Regra do gerente, acima da nota do Dados: CONFLITO_DE_VINCULO pode gravar a desativação e devolver campos={ativo}.
// O job não trata conflito como "nada gravado"; usa `campos` (só nomes).

export const RESULTADOS_DA_SINCRONIZACAO = [
  "IGNORADO_INATIVO",
  "CONFLITO_DE_VINCULO",
  "REATIVACAO_BLOQUEADA",
  "EMAIL_EM_USO_APAGADO",
  "CRIADO",
  "DESATIVADO",
  "ATUALIZADO",
  "SEM_MUDANCA",
] as const;

export type AcaoDoColaborador = (typeof RESULTADOS_DA_SINCRONIZACAO)[number];

export type LinhaDaSincronizacao = {
  resultado: AcaoDoColaborador;
  usuarioId: string | null;
  pessoaId: string | null;
  /** Nomes de campos (ex.: usuario.telefone, ativo). Nunca valores. */
  campos: string[];
};

export type SincronizarColaborador = (plano: PlanoDoColaborador) => Promise<LinhaDaSincronizacao>;

export type RepositorioColaboradores = {
  salvarColaborador: SincronizarColaborador;
  /** Achado 9: só ids. A função recusa lista nula, vazia, em branco ou acima de 5000 (22023). */
  listarLoginsAtivosForaDoIam(emails: string[]): Promise<string[]>;
};

const NOME_DE_CAMPO = /^[a-z_][a-z0-9_.]*$/i;

function resultadoConhecido(valor: string): valor is AcaoDoColaborador {
  return (RESULTADOS_DA_SINCRONIZACAO as readonly string[]).includes(valor);
}

/** Só nomes. Um valor que tenha vazado (e-mail, telefone) não segue para o resumo. */
export function camposDaFuncao(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  return valor.filter((item): item is string => typeof item === "string" && NOME_DE_CAMPO.test(item));
}

async function uma<T extends Record<string, unknown>>(executor: Executor, consulta: ReturnType<typeof sql>): Promise<T | undefined> {
  return (await executor.execute<T>(consulta)).rows[0] as T | undefined;
}

export function criarRepositorioColaboradores(db: Db): RepositorioColaboradores {
  return {
    async salvarColaborador(plano) {
      return db.transaction(async (tx) => {
        // O driver manda um array JS como texto simples; array[$n]::text[] chega como text[] de verdade.
        const linha = await uma<{ resultado: string | null; usuario_id: string | null; pessoa_id: string | null; campos: unknown }>(
          tx,
          sql`select resultado, usuario_id, pessoa_id, campos from eventos.sincronizar_colaborador(
                ${plano.iamControlUserId},
                ${plano.email},
                ${plano.nome},
                ${plano.telefone},
                ${plano.ativo},
                ${plano.escalavel},
                ${
                  plano.funcoesDoEventos.length === 0
                    ? sql`array[]::text[]`
                    : sql`array[${sql.join(
                        plano.funcoesDoEventos.map((codigo) => sql`${codigo}`),
                        sql`, `,
                      )}]::text[]`
                }
              )`,
        );
        const resultado = linha?.resultado ?? "";
        if (!resultadoConhecido(resultado)) {
          throw new Error("Resultado de eventos.sincronizar_colaborador fora da lista.");
        }
        return {
          resultado,
          usuarioId: linha?.usuario_id ?? null,
          pessoaId: linha?.pessoa_id ?? null,
          campos: camposDaFuncao(linha?.campos),
        };
      });
    },
    async listarLoginsAtivosForaDoIam(emails) {
      const lista = sql`array[${sql.join(
        emails.map((email) => sql`${email}`),
        sql`, `,
      )}]::text[]`;
      const linhas = await db.execute<{ usuario_id: string }>(sql`select usuario_id from eventos.logins_ativos_fora_do_iam(${lista})`);
      return linhas.rows.map((linha) => linha.usuario_id);
    },
  };
}
