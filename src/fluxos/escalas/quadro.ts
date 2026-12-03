import { bancoParaLeitura } from "@/fluxos/_base";
import { criarRepositorioTrilhas, type EventoDoQuadro, montarQuadro, type PrazosDasTrilhas, type TrilhaDoQuadro } from "@/modules/escala";
import { dataEmSaoPaulo } from "@/modules/eventos";
import { eventoDeCasa } from "@/modules/logistica";

// Quadro das trilhas (docs/07 §4.12): a leitura única que o Painel de controle e o Dashboard compartilham, para os dois
// mostrarem os mesmos números. Só leitura.

export type QuadroDasTrilhas = {
  /** Dia de hoje em São Paulo (AAAA-MM-DD). */
  hoje: string;
  /** Eventos que ainda não terminaram, fora Masterclass, cancelados e concluídos. */
  eventos: EventoDoQuadro[];
  /** As trilhas que se aplicam, com o estado e o prazo de cada uma. */
  trilhas: TrilhaDoQuadro[];
  prazos: PrazosDasTrilhas;
};

export async function carregarQuadroDasTrilhas(agora: Date, filtro: { poloCodigo?: string | null; tipoSigla?: string | null } = {}): Promise<QuadroDasTrilhas> {
  const repositorio = criarRepositorioTrilhas(await bancoParaLeitura());
  const hoje = dataEmSaoPaulo(agora);
  const [eventos, prazos] = await Promise.all([repositorio.quadro({ de: hoje, ...filtro }), repositorio.prazos()]);
  return { hoje, eventos, trilhas: montarQuadro(eventos, { hoje, prazos, deCasa: eventoDeCasa }), prazos };
}

/** Os prazos em vigor (dias de cada marco e dias de atenção), para as telas que os explicam. */
export async function carregarPrazosDasTrilhas(): Promise<PrazosDasTrilhas> {
  return criarRepositorioTrilhas(await bancoParaLeitura()).prazos();
}
