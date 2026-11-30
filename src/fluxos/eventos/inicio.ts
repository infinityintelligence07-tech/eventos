import { bancoParaLeitura, type LinhaDaFila } from "@/fluxos/_base";
import { criarRepositorioCalendario, dataEmSaoPaulo, type EventoNoCalendario, pendenciasDosEventos, somarDias } from "@/modules/eventos";

// Item dos Eventos no Início (docs/07 §7.3): reaproveita as pendências do Calendário. "Confronto sem fila" saiu do
// Início (e do topo de Escalas) a pedido do time; a falta da fila continua aparecendo na escala do próprio evento.

/** Mesmo formato em todos os fluxos (docs/07 §7.3). */
export type ItemDoInicio = {
  chave: string;
  titulo: string;
  quantidade: number;
  href: string;
  exemplos: { rotulo: string; detalhe?: string; href: string }[];
  /** Linhas da fila "Precisa de ação" do Painel de controle. */
  fila?: LinhaDaFila[];
};

const DIAS_DE_PENDENCIAS = 90;
const EXEMPLOS = 6;

const dataCurta = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;

export async function resumoParaInicio(agora: Date): Promise<ItemDoInicio[]> {
  const hoje = dataEmSaoPaulo(agora);
  const eventos = await criarRepositorioCalendario(await bancoParaLeitura()).eventosDoPeriodo({ de: hoje, ate: somarDias(hoje, DIAS_DE_PENDENCIAS) });
  const { semCodigo } = pendenciasDosEventos(eventos, hoje);
  const exemplo = (evento: EventoNoCalendario) => ({ rotulo: evento.codigo ?? evento.nome, detalhe: dataCurta(evento.dataInicio), href: `/eventos/${evento.id}` });

  return [
    {
      chave: "eventos-sem-codigo",
      titulo: "Pendências da sincronização",
      quantidade: semCodigo.length,
      href: "/calendario",
      exemplos: semCodigo.slice(0, EXEMPLOS).map(exemplo),
      // Sem código o evento fica só aqui na fila (o Início tira a linha dele de "escalas a montar"). O que já
      // começou não tem prazo: vai para o fim.
      fila: semCodigo.map((evento) => ({
        chave: `evento-sem-codigo-${evento.id}`,
        titulo: `${evento.nome} com cadastro incompleto`,
        detalhe: `Sem código no IAM Control · ${evento.dataInicio === evento.dataFim ? `em ${dataCurta(evento.dataInicio)}` : `de ${dataCurta(evento.dataInicio)} a ${dataCurta(evento.dataFim)}`}`,
        href: `/eventos/${evento.id}`,
        acao: "Ver evento",
        vence: evento.dataInicio >= hoje ? evento.dataInicio : null,
        etiqueta: "Sincronização",
        eventoId: evento.id,
      })),
    },
  ];
}
