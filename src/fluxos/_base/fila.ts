/**
 * Linha da fila "Precisa de ação" do Painel de controle (doc 08 §4). Cada fluxo monta as suas dentro do próprio
 * `resumoParaInicio`, no campo `fila` do item; o Início junta, agrupa por prazo e ordena.
 */
export type LinhaDaFila = {
  /** Estável entre cargas (chave do React). */
  chave: string;
  titulo: string;
  detalhe: string;
  href: string;
  /** Rótulo da ação da linha: "Montar escala", "Pedir voo". */
  acao: string;
  /** Dia (AAAA-MM-DD) em que vence ou acontece; `null` = sem prazo. Decide o grupo e a ordem. */
  vence: string | null;
  /**
   * `critica`: já passou do prazo ou tem alerta crítico (vai para "Hoje", em vermelho, mesmo com `vence` no futuro).
   * `agora`: não tem data, mas é para resolver já (copy desatualizada, custo para auditar): vai para "Hoje".
   */
  urgencia?: "critica" | "agora";
  /** Texto da etiqueta; sem ele vale o calculado de `vence` ("Hoje", "Amanhã", "Em 4 dias"). */
  etiqueta?: string;
  /** Quantas pendências a linha representa (várias enquetes numa linha só). Padrão 1. */
  quantidade?: number;
  /** Vagas da escala; `total` 0 = vagas ainda não definidas. */
  vagas?: { preenchidas: number; total: number };
  /** Evento da linha, para o Início não repetir o mesmo evento em duas áreas. */
  eventoId?: string;
  /** Linha de uma etapa de trilha (docs/07 §4.12): qual trilha e o que falta fazer nela. Escolhe o ícone. */
  trilha?: { tipo: "COM_VOO" | "SEM_VOO"; etapa: "criar" | "enviar" | "corrigir" | "aprovar" };
  /**
   * Cor da linha quando o prazo tem regra própria. Sem ele vale o calculado de `vence`. Nas trilhas o prazo vale até
   * o fim do dia: "vence hoje" é atenção, não atraso.
   */
  tom?: "perigo" | "atencao" | "neutro";
};
