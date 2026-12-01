import type { PgBoss, Queue } from "pg-boss";

/**
 * Cria a fila ou, se ela já existe, aplica as opções de agora. `createQueue` sozinho não altera uma fila que já existe:
 * a fila da sincronização de turmas foi criada com limite de 10 minutos e continuou assim em produção depois que o
 * código passou a pedir 25, então toda rodada era marcada como falha aos 10 minutos (01/12/2026). A política da fila
 * não muda depois de criada (o pg-boss não deixa); as outras opções valem para os jobs criados dali em diante.
 */
export async function garantirFila(boss: Pick<PgBoss, "createQueue" | "updateQueue">, nome: string, opcoes: Omit<Queue, "name">): Promise<void> {
  await boss.createQueue(nome, opcoes);
  const ajustaveis: Record<string, unknown> = { ...opcoes };
  // O que o pg-boss só aceita na criação.
  for (const fixa of ["policy", "partition", "deadLetter"]) delete ajustaveis[fixa];
  await boss.updateQueue(nome, ajustaveis);
}
