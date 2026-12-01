import { bancoParaLeitura } from "@/fluxos/_base";
import { criarRepositorioComunicacao } from "@/modules/comunicacao";
import { criarConsultaIndicadores, dataEmSaoPaulo, type IndicadoresGerais, intervaloParaLer, lerPeriodo, montarIndicadoresGerais, type OpcoesDosIndicadores, periodoAnterior } from "@/modules/indicadores";
import { CHAVE_DIAS_DO_AVISO_DE_VOOS, diasDoAtraso, diasDoAvisoConfigurado } from "@/modules/logistica";

import { carregarGestaoDosEventos, type GestaoDaDashboard } from "./prazos";

// Dashboard · Geral (docs/08 §4.1): escalas feitas, voos pedidos e custos por evento, por mês e no ano. No topo, o
// bloco de gestão das escalas e da logística (docs/08 §4.6).

export type FiltrosDaDashboardGeral = { periodo?: string | null; ref?: string | null; polo?: string | null; tipo?: string | null; ver?: string | null };

export type DashboardGeral = {
  indicadores: IndicadoresGerais;
  gestao: GestaoDaDashboard;
  filtros: { polo: string | null; tipo: string | null };
  opcoes: Pick<OpcoesDosIndicadores, "polos" | "tipos">;
  hoje: string;
};

export async function carregarDashboardGeral(pedido: FiltrosDaDashboardGeral, agora: Date): Promise<DashboardGeral> {
  const db = await bancoParaLeitura();
  const consulta = criarConsultaIndicadores(db);
  const hoje = dataEmSaoPaulo(agora);
  const periodo = lerPeriodo(pedido, hoje);
  const opcoes = await consulta.opcoes();
  const polo = opcoes.polos.some((opcao) => opcao.codigo === pedido.polo) ? pedido.polo! : null;
  const tipo = opcoes.tipos.some((opcao) => opcao.sigla === pedido.tipo) ? pedido.tipo! : null;

  const recorte = { poloCodigo: polo, tipoSigla: tipo };
  const intervalo = { ...intervaloParaLer(periodo), ...recorte };
  const anterior = periodoAnterior(periodo);
  const [eventos, pedidos, pessoas, pessoasNoAnterior, diasDoAviso, gestao] = await Promise.all([
    consulta.eventos(intervalo),
    consulta.pedidos(intervalo),
    consulta.pessoasEscaladas({ de: periodo.de, ate: periodo.ate, ...recorte }),
    consulta.pessoasEscaladas({ de: anterior.de, ate: anterior.ate, ...recorte }),
    // O mesmo prazo do aviso de voos (Configurações): pedido feito com menos antecedência já nasce atrasado.
    criarRepositorioComunicacao(db).configuracao(CHAVE_DIAS_DO_AVISO_DE_VOOS),
    carregarGestaoDosEventos({ polo, tipo, ver: pedido.ver }, periodo, agora),
  ]);

  return {
    indicadores: montarIndicadoresGerais({
      periodo,
      eventos,
      pedidos,
      pessoas,
      pessoasNoAnterior,
      prazoDeVooDias: diasDoAtraso(diasDoAvisoConfigurado(diasDoAviso)),
      hoje,
    }),
    gestao,
    filtros: { polo, tipo },
    opcoes: { polos: opcoes.polos, tipos: opcoes.tipos },
    hoje,
  };
}
