import { executarComUmaNovaTentativa, sqlstate, TentativaEsgotadaError } from "@/core/db/nova-tentativa";
import type { IamControlClient } from "@/core/integrations/iam-control";
import { type ColaboradorIgnorado, type LinhaDaSincronizacao, planoDoColaborador, type RepositorioColaboradores } from "@/modules/pessoas";

import { mensagemDeErro } from "./sincronizar-turmas";

export { sqlstate };

// Colaboradores do IAM Control -> eventos.sincronizar_colaborador (C-mínima). Acesso de time é só manual.
// Uma chamada por colaborador, na transação do repositório. O relógio é o now() do servidor.
// Travas: pessoa → pessoa_evento, sempre (a função trava nessa ordem; o salvar do Meu cadastro também).
// Achado 9 (GDT-14): login ativo cujo e-mail saiu do IAM fica para ação manual. O worker não tem SELECT
// em core.usuario (só core.polo), então o relatório de ids não roda daqui sem uma função que devolva só ids.

export type DependenciasColaboradores = {
  iamControl: Pick<IamControlClient, "listarColaboradores">;
  colaboradores: RepositorioColaboradores;
};

export type ResumoColaboradores = {
  lidos: number;
  criados: number;
  atualizados: number;
  desativados: number;
  semMudanca: number;
  inativosIgnorados: number;
  conflitosDeVinculo: number;
  reativacoesBloqueadas: number;
  /** Vem do plano, não do retorno da função. */
  escalaveis: number;
  /** Nomes de campos devolvidos em `campos`. Nunca valores. */
  campos: string[];
  ignorados: ColaboradorIgnorado[];
  falhas: { iamControlUserId: number; erro: string }[];
  /** Segunda 40P01 ou 55P03. Só o índice na lista lida e o SQLSTATE. */
  falhasDeTrava: { indice: number; codigo: string }[];
  /** 22023 (parâmetro inválido). Fora de `falhas`, para o log não levar a mensagem do banco. */
  parametrosInvalidos: number;
};

function resumoVazio(lidos: number): ResumoColaboradores {
  return {
    lidos,
    criados: 0,
    atualizados: 0,
    desativados: 0,
    semMudanca: 0,
    inativosIgnorados: 0,
    conflitosDeVinculo: 0,
    reativacoesBloqueadas: 0,
    escalaveis: 0,
    campos: [],
    ignorados: [],
    falhas: [],
    falhasDeTrava: [],
    parametrosInvalidos: 0,
  };
}

function contar(resumo: ResumoColaboradores, linha: LinhaDaSincronizacao): void {
  switch (linha.resultado) {
    case "CRIADO":
      resumo.criados += 1;
      break;
    case "ATUALIZADO":
      resumo.atualizados += 1;
      break;
    case "DESATIVADO":
      resumo.desativados += 1;
      break;
    case "SEM_MUDANCA":
      resumo.semMudanca += 1;
      break;
    case "IGNORADO_INATIVO":
      resumo.inativosIgnorados += 1;
      break;
    case "CONFLITO_DE_VINCULO":
      resumo.conflitosDeVinculo += 1;
      break;
    case "REATIVACAO_BLOQUEADA":
      resumo.reativacoesBloqueadas += 1;
      break;
    default: {
      const desconhecida: never = linha.resultado;
      throw new Error(`ação desconhecida: ${String(desconhecida)}`);
    }
  }
}

export async function sincronizarColaboradores(deps: DependenciasColaboradores): Promise<ResumoColaboradores> {
  const resposta = await deps.iamControl.listarColaboradores();
  const resumo = resumoVazio(resposta.colaboradores.length);
  const campos = new Set<string>();

  for (const [indice, colaborador] of resposta.colaboradores.entries()) {
    const convertido = planoDoColaborador(colaborador);
    if (!convertido.ok) {
      resumo.ignorados.push({ iamControlUserId: convertido.iamControlUserId, motivo: convertido.motivo });
      continue;
    }
    try {
      // A transação do repositório é refeita por inteiro se o banco devolver 40P01 ou 55P03.
      const linha = await executarComUmaNovaTentativa(() => deps.colaboradores.salvarColaborador(convertido.plano));
      contar(resumo, linha);
      for (const campo of linha.campos) campos.add(campo);
      if (convertido.plano.escalavel) resumo.escalaveis += 1;
    } catch (cause: unknown) {
      // A segunda 40P01/55P03 não para a rodada. A trilha leva o índice e o código; o alerta sai no fim.
      if (cause instanceof TentativaEsgotadaError) {
        resumo.falhasDeTrava.push({ indice, codigo: cause.codigo });
        continue;
      }
      // 22023 é parâmetro inválido. 42501 é permissão: não misturar, e a mensagem do 22023 pode carregar o valor.
      // 23505 (unique) não ganha nova tentativa: entra em `falhas` com a mensagem do banco e a rodada segue sem lançar.
      if (sqlstate(cause) === "22023") {
        resumo.parametrosInvalidos += 1;
        continue;
      }
      resumo.falhas.push({ iamControlUserId: colaborador.id, erro: mensagemDeErro(cause) });
    }
  }

  resumo.campos = [...campos].sort();
  return resumo;
}
