import type { IamControlClient } from "@/core/integrations/iam-control";
import { type ColaboradorIgnorado, type LinhaDaSincronizacao, planoDoColaborador, type RepositorioColaboradores } from "@/modules/pessoas";

import { mensagemDeErro } from "./sincronizar-turmas";

// Colaboradores do IAM Control -> eventos.sincronizar_colaborador (C-mínima). Acesso de time é só manual.
// Uma chamada por colaborador, na transação do repositório. O relógio é o now() do servidor.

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
    parametrosInvalidos: 0,
  };
}

/** Primeiro SQLSTATE da cadeia (o Drizzle guarda o do Postgres na causa). Não lê a mensagem. */
export function sqlstate(cause: unknown): string | undefined {
  const vistos = new Set<unknown>();
  let atual: unknown = cause;
  while (atual && typeof atual === "object" && !vistos.has(atual)) {
    vistos.add(atual);
    const codigo = (atual as { code?: unknown }).code;
    if (typeof codigo === "string" && /^[0-9A-Z]{5}$/.test(codigo)) return codigo;
    atual = atual instanceof Error ? atual.cause : (atual as { cause?: unknown }).cause;
  }
  return undefined;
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

  for (const colaborador of resposta.colaboradores) {
    const convertido = planoDoColaborador(colaborador);
    if (!convertido.ok) {
      resumo.ignorados.push({ iamControlUserId: convertido.iamControlUserId, motivo: convertido.motivo });
      continue;
    }
    try {
      const linha = await deps.colaboradores.salvarColaborador(convertido.plano);
      contar(resumo, linha);
      for (const campo of linha.campos) campos.add(campo);
      if (convertido.plano.escalavel) resumo.escalaveis += 1;
    } catch (cause: unknown) {
      // 22023 é parâmetro inválido. 42501 é permissão: não misturar, e a mensagem do 22023 pode carregar o valor.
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
