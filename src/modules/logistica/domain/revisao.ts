// "Revisar" (docs/07 §4.14): o pedido à agência que deixou de valer como está, porque algo mudou depois dele. Decisão do
// Vitor (01/12/2026): só sinaliza. Nada é cancelado sozinho; alguém do time decide alterar, cancelar ou manter.

/** Valores do CHECK pedido_sdc_revisar_check. */
export const MOTIVOS_DE_REVISAO = ["SAIU_DA_ESCALA", "DEIXOU_DE_VOAR", "DATA_DO_EVENTO_MUDOU", "EVENTO_CANCELADO"] as const;
export type MotivoDeRevisao = (typeof MOTIVOS_DE_REVISAO)[number];

export type RevisaoDoPedido = { motivo: MotivoDeRevisao; detalhe: string | null; desde: Date };

export function rotuloDaRevisao(motivo: MotivoDeRevisao): string {
  switch (motivo) {
    case "SAIU_DA_ESCALA":
      return "Saiu da escala";
    case "DEIXOU_DE_VOAR":
      return "Deixou de ir de avião";
    case "DATA_DO_EVENTO_MUDOU":
      return "A data do evento mudou";
    case "EVENTO_CANCELADO":
      return "Evento cancelado";
    default: {
      const desconhecido: never = motivo;
      throw new Error(`motivo de revisão desconhecido: ${String(desconhecido)}`);
    }
  }
}

/** O que o time lê ao lado do motivo. */
export function explicacaoDaRevisao(motivo: MotivoDeRevisao, comprado: boolean): string {
  switch (motivo) {
    case "SAIU_DA_ESCALA":
      return "A pessoa não está mais na escala deste evento.";
    case "DEIXOU_DE_VOAR":
      return "O deslocamento da pessoa mudou e ela não vai mais de avião.";
    case "DATA_DO_EVENTO_MUDOU":
      return comprado ? "O que foi comprado é para o período antigo." : "A agência ainda não comprou.";
    case "EVENTO_CANCELADO":
      return comprado ? "Cancelar aqui não cancela com a companhia aérea nem com o hotel." : "A compra fica suspensa até o time decidir.";
    default: {
      const desconhecido: never = motivo;
      throw new Error(`motivo de revisão desconhecido: ${String(desconhecido)}`);
    }
  }
}

/** Só no evento cancelado a agência fica impedida de registrar a compra; nos outros casos ela vê o aviso e pode comprar. */
export const compraSuspensa = (motivo: MotivoDeRevisao | null | undefined): boolean => motivo === "EVENTO_CANCELADO";

const dataCurta = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
const periodo = (inicio: string, fim: string) => (inicio === fim ? `em ${dataCurta(inicio)}` : `de ${dataCurta(inicio)} a ${dataCurta(fim)}`);

/** "Era de 07/01 a 09/01, agora é de 14/01 a 16/01." Dias em AAAA-MM-DD (São Paulo). */
export function detalheDaDataAlterada(de: { inicio: string; fim: string }, para: { inicio: string; fim: string }): string {
  return `Era ${periodo(de.inicio, de.fim)}, agora é ${periodo(para.inicio, para.fim)}.`;
}
