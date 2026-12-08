import type { Job, PgBoss, Queue } from "pg-boss";

import { worker } from "@/core/db/client";
import { iamControlDoAmbiente } from "@/core/integrations/iam-control";
import { logger, withCorrelationId } from "@/core/logging";
import { criarRepositorioColaboradores } from "@/modules/pessoas";

import { executarHandlerDoJob } from "./falha-do-erro";
import { marcaDoIam } from "./marca-do-iam";
import { type ResumoColaboradores, sincronizarColaboradores } from "./sincronizar-colaboradores";
import { garantirFila } from "./fila";

export const SINCRONIZAR_COLABORADORES_JOB = "sincronizar-colaboradores";
/** A cada 30 minutos, das 6h às 23h (horário de Brasília), defasado da sincronização de turmas. */
export const SINCRONIZAR_COLABORADORES_CRON = "15,45 6-23 * * *";

const OPCOES = {
  policy: "exclusive",
  expireInSeconds: 600,
  retryLimit: 2,
  retryDelay: 60,
  retryBackoff: true,
  retentionSeconds: 7 * 24 * 3600,
  deleteAfterSeconds: 7 * 24 * 3600,
} satisfies Omit<Queue, "name">;

const COMPONENTE = "sincronizar-colaboradores";

/** Contagens e nomes de campos. Conflito e bloqueio: só tipo e contagem, sem e-mail, nome, telefone ou id do IAM. */
export function registrarResumoDeColaboradores(resumo: ResumoColaboradores): void {
  const { ignorados, falhas, falhasDeTrava, ...contagens } = resumo;
  logger.info(
    { componente: COMPONENTE, ...contagens, ignorados: ignorados.length, falhas: falhas.length, falhasDeTrava: falhasDeTrava.length },
    "colaboradores sincronizados",
  );
  if (resumo.conflitosDeVinculo > 0) {
    logger.warn({ componente: COMPONENTE, tipo: "CONFLITO_DE_VINCULO", contagem: resumo.conflitosDeVinculo }, "conflito de vínculo na sincronização de colaboradores");
  }
  if (resumo.reativacoesBloqueadas > 0) {
    logger.warn({ componente: COMPONENTE, tipo: "REATIVACAO_BLOQUEADA", contagem: resumo.reativacoesBloqueadas }, "reativação bloqueada na sincronização de colaboradores");
  }
  if (resumo.parametrosInvalidos > 0) {
    logger.error({ componente: COMPONENTE, sqlstate: "22023", contagem: resumo.parametrosInvalidos }, "parâmetro inválido na sincronização de colaboradores");
  }
  if (ignorados.length) {
    logger.warn(
      {
        componente: COMPONENTE,
        contagem: ignorados.length,
        motivos: ignorados.map((item) => item.motivo),
        ...marcasDe(ignorados.map((item) => item.iamControlUserId)),
      },
      "colaboradores ignorados",
    );
  }
  if (falhasDeTrava.length) {
    logger.error(
      {
        componente: COMPONENTE,
        contagem: falhasDeTrava.length,
        codigos: falhasDeTrava.map((item) => item.codigo),
        ...marcasDe(falhasDeTrava.map((item) => item.iamControlUserId)),
      },
      "falha de trava na sincronização de colaboradores",
    );
  }
  if (falhas.length) {
    logger.error(
      {
        componente: COMPONENTE,
        contagem: falhas.length,
        codigos: falhas.map((item) => item.codigo),
        ...marcasDe(falhas.map((item) => item.iamControlUserId)),
      },
      "colaboradores com falha",
    );
  }
}

/** Com chave, a marca truncada. Sem chave, o campo nem entra no objeto. */
function marcasDe(ids: number[]): { marcas?: string[] } {
  const marcas = ids.map((id) => marcaDoIam(id));
  if (marcas.some((marca) => marca === undefined)) return {};
  return { marcas: marcas.filter((marca): marca is string => marca !== undefined) };
}

/**
 * Registra o resumo e, se alguma segunda tentativa de trava falhou, lança.
 * O pg-boss marca o job como falho (retryLimit da fila) e o alerta sai daí. A mensagem só diz a contagem.
 */
export function concluirRodadaDeColaboradores(resumo: ResumoColaboradores): void {
  registrarResumoDeColaboradores(resumo);
  if (resumo.falhasDeTrava.length > 0) {
    throw new Error(`sincronização de colaboradores terminou com ${resumo.falhasDeTrava.length} falha(s) de trava`);
  }
}

/** Sincroniza com as dependências reais e registra o resumo no log (sem e-mails nem nomes). */
export async function executarSincronizacaoDeColaboradores(): Promise<ResumoColaboradores> {
  const resumo = await sincronizarColaboradores({
    iamControl: iamControlDoAmbiente(),
    colaboradores: criarRepositorioColaboradores(worker.db),
  });
  concluirRodadaDeColaboradores(resumo);
  return resumo;
}

async function handle(job: Job<object>): Promise<void> {
  await withCorrelationId(job.id, async () => {
    await executarHandlerDoJob(() => executarSincronizacaoDeColaboradores());
  });
}

export async function registrarSincronizacaoDeColaboradores(boss: PgBoss): Promise<void> {
  await garantirFila(boss, SINCRONIZAR_COLABORADORES_JOB, OPCOES);
  await boss.schedule(SINCRONIZAR_COLABORADORES_JOB, SINCRONIZAR_COLABORADORES_CRON, null, { tz: "America/Sao_Paulo" });
  await boss.work<object>(SINCRONIZAR_COLABORADORES_JOB, { batchSize: 1 }, async (jobs) => {
    for (const job of jobs) await handle(job);
  });
}
