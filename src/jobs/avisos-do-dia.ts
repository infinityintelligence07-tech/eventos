import type { Executor } from "@/core/db/database";
import { avisoDeEventoConcluido, avisosDoDia, criarRepositorioAvisos, DIAS_DE_GUARDA, type NovoAviso } from "@/modules/avisos";
import { criarRepositorioTrilhas, eventoConcluido, montarQuadro } from "@/modules/escala";
import { dataEmSaoPaulo } from "@/modules/eventos";
import { eventoDeCasa } from "@/modules/logistica";

// Avisos do dia (docs/07 §4.13): trilha que liberou, os três lembretes de cada prazo e evento que ficou concluído. Roda
// uma vez por dia, cedo. Rodar de novo no mesmo dia não repete nada: cada aviso tem uma chave única.

export type ResumoDosAvisosDoDia = { hoje: string; montados: number; gravados: number; apagados: number };

const UM_DIA_MS = 24 * 60 * 60 * 1000;

/** `db`: a conexão do worker (ou a do teste). Lê o quadro sem nomes, que é o que o papel do worker enxerga. */
export async function gerarAvisosDoDia(db: Executor, agora: Date): Promise<ResumoDosAvisosDoDia> {
  const hoje = dataEmSaoPaulo(agora);
  const trilhas = criarRepositorioTrilhas(db);
  const avisos = criarRepositorioAvisos(db);
  const [eventos, prazos, desligados] = await Promise.all([trilhas.quadro({ de: hoje, semNomes: true, semSemeados: true }), trilhas.prazos(), avisos.desligados()]);
  const quadro = montarQuadro(eventos, { hoje, prazos, deCasa: eventoDeCasa });

  const concluidos = eventos.filter(eventoConcluido);
  const jaAvisados = await avisos.eventosComAviso("EVENTO_CONCLUIDO", concluidos.map((evento) => evento.id));
  const montados: NovoAviso[] = [
    ...avisosDoDia(quadro, { hoje, diasDeAtencao: prazos.diasDeAtencao }),
    ...concluidos.filter((evento) => !jaAvisados.has(evento.id)).map(avisoDeEventoConcluido),
  ].filter((aviso) => !desligados.has(aviso.tipo));

  const gravados = await avisos.criar(montados);
  const apagados = await avisos.apagarAntigos(new Date(agora.getTime() - DIAS_DE_GUARDA * UM_DIA_MS));
  return { hoje, montados: montados.length, gravados, apagados };
}
