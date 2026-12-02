// Mantém algumas conexões do pool abertas enquanto o site está em uso.
//
// O pool fecha a conexão que fica CONEXAO_PARADA_MS sem uso (database.ts). O servidor do app fica longe do banco, e
// abrir conexão custa várias idas e voltas: medido em produção, a primeira consulta com o pool vazio leva ~700 ms a
// mais. Quem parava cinco minutos (ler uma escala, atender alguém) pagava isso no clique seguinte.
//
// De tempos em tempos, as conexões paradas recebem um `select 1`, o que zera o relógio delas no pool. Duas regras
// protegem as vagas do pooler (vagas.ts):
//   - nada é aberto antes do primeiro uso de verdade: processo que acabou de subir (troca de versão no deploy) não
//     ocupa vaga sozinho;
//   - sem uso por `janelaDeUsoMs`, o aquecimento para e as conexões fecham sozinhas (noite, fim de semana).

export type PoolAquecivel = {
  query(texto: string): Promise<unknown>;
  readonly waitingCount: number;
  readonly ending: boolean;
};

export type OpcoesDoAquecimento = {
  /** Quantas conexões ficam abertas. Conta dentro do limite do pool. */
  conexoes: number;
  /** Intervalo entre as batidas. Tem de ser menor que o tempo de conexão parada do pool. */
  intervaloMs: number;
  /** Tempo sem uso depois do qual o pool deixa de ser mantido. */
  janelaDeUsoMs: number;
  agora?: () => number;
};

export type Aquecimento = {
  /** Chamado a cada uso de verdade do pool: é o que mantém o aquecimento ligado. */
  usado(): void;
  /** Uma batida agora (o temporizador chama; exposto para os testes). */
  bater(): Promise<void>;
  parar(): void;
};

export function manterAquecido(pool: PoolAquecivel, opcoes: OpcoesDoAquecimento): Aquecimento {
  const agora = opcoes.agora ?? Date.now;
  let ultimoUso: number | null = null;
  let batendo = false;

  async function bater(): Promise<void> {
    if (batendo || pool.ending) return;
    if (ultimoUso === null || agora() - ultimoUso > opcoes.janelaDeUsoMs) return;
    // Fila no pool = as conexões estão em uso agora; a batida só entraria na frente de quem está esperando.
    if (pool.waitingCount > 0) return;
    batendo = true;
    try {
      // Consultas simultâneas pegam conexões diferentes (e abrem as que faltam até `conexoes`). Falha não importa
      // aqui: quem precisar do banco em seguida recebe o erro de verdade.
      await Promise.allSettled(Array.from({ length: opcoes.conexoes }, () => pool.query("select 1")));
    } finally {
      batendo = false;
    }
  }

  const temporizador = setInterval(() => void bater(), opcoes.intervaloMs);
  // Não segura o processo no ar (scripts, testes).
  temporizador.unref();

  return {
    usado: () => {
      ultimoUso = agora();
    },
    bater,
    parar: () => clearInterval(temporizador),
  };
}
