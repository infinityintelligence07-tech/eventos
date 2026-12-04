import type { Executor } from "@/core/db/database";
import { criarRepositorioComunicacao, listarEmPortugues, type RepositorioComunicacao } from "@/modules/comunicacao";
import { juntarFuncoes } from "@/modules/escala";

/** O repositório da comunicação com o texto da função já na ordem de exibição (copy e mensagem). */
export function criarRepositorioDaComunicacao(executor: Executor): RepositorioComunicacao {
  const repo = criarRepositorioComunicacao(executor);
  return {
    ...repo,
    async equipe(eventoIds, convocacaoId) {
      const pessoas = await repo.equipe(eventoIds, convocacaoId);
      return pessoas.map((pessoa) => ({ ...pessoa, funcao: juntarFuncoes(pessoa.funcoes, listarEmPortugues) }));
    },
  };
}
