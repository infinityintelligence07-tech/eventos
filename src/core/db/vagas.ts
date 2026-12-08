// Quantas conexões cada pool de produção pode abrir.
//
// Em produção todo mundo entra pelo pooler do Supabase em modo sessão, que tem VAGAS_DO_POOLER vagas no total e recusa
// a conexão seguinte na hora ("max clients reached in session mode"), em vez de enfileirar. Sem limite, o site sozinho
// podia abrir 23 (o padrão do pg é 10 por pool) e o worker 6: em 01/12/2026 as vagas esgotaram, páginas passaram a
// responder "não foi possível carregar", o worker não conseguia conectar e o deploy parava no passo de migrations.
//
// Com o limite, o que passa do pool espera na fila do próprio pool (alguns milissegundos), em vez de falhar. A soma do
// pior caso tem de deixar folga para o passo de migrations do deploy e para a troca de versão, quando o processo antigo
// e o novo ficam no ar ao mesmo tempo. Se o pool do Supabase aumentar, estes números podem subir junto.

/** Vagas do pooler do Supabase em modo sessão (painel do projeto: Database › Connection pooling). */
export const VAGAS_DO_POOLER = 15;

export const VAGAS = {
  /** Leituras das telas (`eventos-web-leitura`): é onde o site mais conecta. */
  leitura: 4,
  /** Escritas das ações do time (`eventos-web-escrita`): uma transação curta por ação. */
  escrita: 2,
  /** O pool do ambiente (`eventos-web`): saúde e a leitura da versão do worker. A sincronização de colaboradores chama `eventos.sincronizar_colaborador` pelo pool do worker (`WORKER_DATABASE_URL`, papel `app_eventos_worker`, porta 5432 por causa do LISTEN do pg-boss). */
  ambiente: 2,
  /** Jobs do worker com o papel dele (`eventos-worker`): uma transação por vez em cada job. */
  worker: 2,
  /** A fila do pg-boss (`eventos-worker`): consultas curtas de tempos em tempos. */
  fila: 2,
} as const;

/**
 * Conexões que ficam abertas enquanto o site está em uso (aquecimento.ts), para o clique depois de uma pausa não
 * pagar a reabertura. Contam dentro de VAGAS.leitura e VAGAS.escrita: o pior caso do orçamento não muda. O que muda é o
 * piso: com alguém usando o site (ou até AQUECIMENTO.janelaDeUsoMs depois), estas vagas ficam ocupadas.
 */
export const AQUECIMENTO = {
  leitura: 2,
  /** Uma conexão de escrita pronta: sem ela, o primeiro "salvar" depois de 5 minutos parado pagava a reabertura (~700 ms). */
  escrita: 1,
  /** Menor que CONEXAO_PARADA_MS (database.ts), senão a conexão fecha antes da batida. */
  intervaloMs: 4 * 60 * 1000,
  /** Cobre o almoço; à noite e no fim de semana o pool esvazia e as vagas voltam. */
  janelaDeUsoMs: 2 * 60 * 60 * 1000,
} as const;

/** No banco local não há pooler, e leitura e escrita dividem o pool do ambiente. */
export const VAGAS_NO_BANCO_LOCAL = 10;
