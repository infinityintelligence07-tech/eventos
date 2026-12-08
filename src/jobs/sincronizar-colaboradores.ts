import { executarComUmaNovaTentativa, sqlstate, TentativaEsgotadaError } from "@/core/db/nova-tentativa";
import type { IamControlClient } from "@/core/integrations/iam-control";
import { getCorrelationId, logger } from "@/core/logging";
import { type ColaboradorIgnorado, type LinhaDaSincronizacao, planoDoColaborador, type RepositorioColaboradores } from "@/modules/pessoas";

import { falhaDoErro } from "./falha-do-erro";
import { marcaDoIam } from "./marca-do-iam";

export { sqlstate };

// Colaboradores do IAM Control -> eventos.sincronizar_colaborador (C-mínima). Acesso de time é só manual.
// Uma chamada por colaborador, na transação do repositório. O relógio é o now() do servidor.
// Travas: pessoa → pessoa_evento, sempre (a função trava nessa ordem; o salvar do Meu cadastro também).
// Achado 9 fica de fora até a correção do N2. O job não chama eventos.logins_ativos_fora_do_iam.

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
  /** E-mail do IAM já usado por um login apagado. Só a contagem. */
  emailsEmUsoApagado: number;
  /** Vem do plano, não do retorno da função. */
  escalaveis: number;
  /** Nomes de campos devolvidos em `campos`. Nunca valores. */
  campos: string[];
  ignorados: ColaboradorIgnorado[];
  /** Código do pg, constraint e, quando vierem, table e column. Sem message, detail, hint, where nem stack. */
  falhas: { iamControlUserId: number; codigo: string; constraint: string; table?: string; column?: string }[];
  /** Segunda 40P01 ou 55P03. O id é o `id` da lista do IAM (`iamControlUserId`). */
  falhasDeTrava: { iamControlUserId: number; codigo: string }[];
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
    emailsEmUsoApagado: 0,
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
    case "EMAIL_EM_USO_APAGADO":
      resumo.emailsEmUsoApagado += 1;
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
      // A transação do repositório é refeita por inteiro se o banco devolver 40P01 ou 55P03.
      const linha = await executarComUmaNovaTentativa(() => deps.colaboradores.salvarColaborador(convertido.plano));
      contar(resumo, linha);
      for (const campo of linha.campos) campos.add(campo);
      if (convertido.plano.escalavel) resumo.escalaveis += 1;
    } catch (cause: unknown) {
      // A segunda 40P01/55P03 não para a rodada. O resumo guarda o id; o log que sai leva só o código.
      if (cause instanceof TentativaEsgotadaError) {
        resumo.falhasDeTrava.push({ iamControlUserId: colaborador.id, codigo: cause.codigo });
        continue;
      }
      // 54000 estoura o limite de desativações. A chamada já desfez. Sem nova tentativa, e a rodada para.
      if (sqlstate(cause) === "54000") {
        const marca = marcaDoIam(colaborador.id);
        logger.error(
          {
            evento: "sincronizacao.limite_desativacao_atingido",
            codigo: "54000",
            correlationId: getCorrelationId(),
            lidos: resumo.lidos,
            desativados: resumo.desativados,
            ...(marca ? { marca } : {}),
          },
          "limite de desativação atingido",
        );
        throw cause;
      }
      // 22023 é parâmetro inválido: só o SQLSTATE e a contagem, fora de `falhas`.
      // Qualquer outro código vai para `falhas` só com codigo, constraint e, se vierem, table e column.
      if (sqlstate(cause) === "22023") {
        resumo.parametrosInvalidos += 1;
        continue;
      }
      resumo.falhas.push({ iamControlUserId: colaborador.id, ...falhaDoErro(cause) });
    }
  }

  resumo.campos = [...campos].sort();
  return resumo;
}
