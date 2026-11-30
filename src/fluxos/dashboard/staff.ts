import { bancoParaLeitura } from "@/fluxos/_base";
import {
  criarConsultaIndicadores,
  dataEmSaoPaulo,
  type FiltrosDoStaff,
  type IndicadoresDoStaff,
  lerFiltrosDoStaff,
  lerPeriodoDoStaff,
  montarIndicadoresDoStaff,
  type OpcoesDosIndicadores,
  type PeriodoDoStaff,
} from "@/modules/indicadores";

// Dashboard · Staff (docs/08 §4.2): quem mais serve, quem mais desmarca, quem responde e quem nunca responde.

export type PedidoDaDashboardDoStaff = {
  periodo?: string | null;
  polo?: string | null;
  funcao?: string | null;
  busca?: string | null;
  ordem?: string | null;
  agrupar?: string | null;
};

export type DashboardDoStaff = IndicadoresDoStaff & {
  periodo: PeriodoDoStaff;
  filtros: FiltrosDoStaff;
  opcoes: Pick<OpcoesDosIndicadores, "polos" | "funcoes">;
  /** Staff ativo cadastrado, sem filtro: separa "ninguém cadastrado" de "ninguém com esses filtros". */
  totalDoStaff: number;
  /** Dia de hoje em São Paulo (AAAA-MM-DD). */
  hoje: string;
};

export async function carregarDashboardDoStaff(pedido: PedidoDaDashboardDoStaff, agora: Date): Promise<DashboardDoStaff> {
  const consulta = criarConsultaIndicadores(await bancoParaLeitura());
  const hoje = dataEmSaoPaulo(agora);
  const periodo = lerPeriodoDoStaff(pedido.periodo, hoje);
  const [staff, opcoes] = await Promise.all([consulta.staff({ de: periodo.de, ate: periodo.ate }, agora), consulta.opcoes()]);
  const filtros = lerFiltrosDoStaff(pedido, opcoes);
  return {
    ...montarIndicadoresDoStaff(staff, filtros),
    periodo,
    filtros,
    opcoes: { polos: opcoes.polos, funcoes: opcoes.funcoes },
    totalDoStaff: staff.length,
    hoje,
  };
}
