import { bancoParaLeitura } from "@/fluxos/_base";
import { carregarPedidosParaRevisar, type PedidoParaRevisar } from "@/fluxos/logistica";
import { criarRepositorioTrilhas, marcosDaTrilha, type PendenciaDaTrilha, type TipoDaTrilha } from "@/modules/escala";

import { carregarTrilhasDoEvento, type EtapaFeita } from "./trilhas";

// Exceções do evento no Resumo (docs/08 §5): a data mudou no IAM Control e o que ficou para revisar. Só leitura.

/** Por quantos dias a faixa da data alterada continua no Resumo depois que não há mais nada para revisar. */
const DIAS_DA_FAIXA = 30;
const UM_DIA_MS = 24 * 60 * 60 * 1000;

export type PrazoAntesEDepois = {
  tipo: TipoDaTrilha;
  etapa: "ENVIO" | "APROVACAO";
  /** O prazo contado da data antiga do evento. */
  era: string;
  /** O prazo contado da data nova. Nulo quando a etapa já foi feita: o que foi feito não é recalculado. */
  novo: string | null;
  feita: EtapaFeita | null;
  pendencia: Pick<PendenciaDaTrilha, "dias" | "situacao"> | null;
};

export type ExcecoesDoEvento = {
  dataAlterada: { em: Date; de: { inicio: string; fim: string }; para: { inicio: string; fim: string }; prazos: PrazoAntesEDepois[] } | null;
  paraRevisar: PedidoParaRevisar[];
};

export async function carregarExcecoesDoEvento(eventoId: string, agora: Date): Promise<ExcecoesDoEvento> {
  const repositorio = criarRepositorioTrilhas(await bancoParaLeitura());
  const [mudanca, paraRevisar] = await Promise.all([repositorio.ultimaMudancaDeData(eventoId), carregarPedidosParaRevisar({ eventoId })]);
  // A faixa fica enquanto houver pedido para revisar por causa da data, ou por um mês depois da mudança.
  const recente = mudanca !== null && agora.getTime() - mudanca.em.getTime() <= DIAS_DA_FAIXA * UM_DIA_MS;
  const pendente = paraRevisar.some((pedido) => pedido.motivo === "DATA_DO_EVENTO_MUDOU");
  if (!mudanca || !(recente || pendente)) return { dataAlterada: null, paraRevisar };

  const doEvento = await carregarTrilhasDoEvento(eventoId, agora);
  const prazos = (doEvento?.trilhas ?? [])
    .filter((trilha) => trilha.aplicavel)
    .flatMap((trilha): PrazoAntesEDepois[] => {
      const antigos = marcosDaTrilha(trilha.tipo, mudanca.de.inicio, doEvento!.prazos);
      const daEtapa = (etapa: "ENVIO" | "APROVACAO"): PrazoAntesEDepois => {
        const feita = etapa === "ENVIO" ? trilha.envio : trilha.aprovacao;
        const chave = etapa === "ENVIO" ? "envio" : "aprovacao";
        return {
          tipo: trilha.tipo,
          etapa,
          era: antigos[chave],
          novo: feita ? null : trilha.marcos[chave],
          feita,
          pendencia: trilha.pendencia?.etapa === etapa ? { dias: trilha.pendencia.dias, situacao: trilha.pendencia.situacao } : null,
        };
      };
      return [daEtapa("ENVIO"), daEtapa("APROVACAO")];
    });
  return { dataAlterada: { ...mudanca, prazos }, paraRevisar };
}
