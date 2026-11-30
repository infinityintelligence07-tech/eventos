import { bancoParaLeitura } from "@/fluxos/_base";
import { criarRepositorioTrilhas, eventoEncerrado, type PrazosDasTrilhas, type SituacaoDaTrilha, situacaoDaTrilha, TIPOS_DE_TRILHA, trilhaAplicavel } from "@/modules/escala";
import { dataEmSaoPaulo } from "@/modules/eventos";
import { eventoDeCasa } from "@/modules/logistica";

// Trilhas da escala de um evento (docs/07 §4.9): o estado de cada uma no dia, os marcos e a etapa que falta, com o
// prazo. Só leitura. As telas ainda mostram a escala por inteiro; esta consulta é a base das próximas (montagem e
// aprovação por trilha, Painel de controle e Dashboard por prazo).

export type TrilhasDoEvento = {
  eventoId: string;
  /** Vazio em Masterclass: ela não passa por aprovação e não tem trilha. */
  trilhas: SituacaoDaTrilha[];
  /**
   * Pessoas da escala sem deslocamento informado: não dá para saber se vão de avião. Enquanto isso contam na trilha
   * sem voo, e este número é a pendência de classificação.
   */
  semClassificacao: number;
  prazos: PrazosDasTrilhas;
};

export async function carregarTrilhasDoEvento(eventoId: string, agora: Date): Promise<TrilhasDoEvento | null> {
  const repositorio = criarRepositorioTrilhas(await bancoParaLeitura());
  const evento = await repositorio.evento(eventoId);
  if (!evento) return null;
  const prazos = await repositorio.prazos();
  if (evento.masterclass) return { eventoId, trilhas: [], semClassificacao: 0, prazos };

  const [gravadas, pessoas] = await Promise.all([repositorio.doEvento(eventoId), repositorio.pessoasPorTrilha(eventoId)]);
  const hoje = dataEmSaoPaulo(agora);
  const encerrado = eventoEncerrado(evento.status);
  const trilhas = TIPOS_DE_TRILHA.map((tipo) =>
    situacaoDaTrilha({
      tipo,
      status: gravadas.find((trilha) => trilha.tipo === tipo)?.status ?? "EM_MONTAGEM",
      aplicavel: trilhaAplicavel(tipo, { semVoo: evento.semVoo, deCasa: eventoDeCasa(evento.poloCodigo), pessoasDeAviao: pessoas.COM_VOO }),
      pessoas: tipo === "SEM_VOO" ? pessoas.SEM_VOO + pessoas.semClassificacao : pessoas.COM_VOO,
      dataInicio: evento.dataInicio,
      hoje,
      encerrado,
      prazos,
    }),
  );
  return { eventoId, trilhas, semClassificacao: pessoas.semClassificacao, prazos };
}
