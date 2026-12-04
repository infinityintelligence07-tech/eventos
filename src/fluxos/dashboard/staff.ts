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
  type PessoaSemServirNoRecorte,
  quemEstaHaEventosSeguidosSemServir,
  semServirNoRecorte,
} from "@/modules/indicadores";

// Dashboard · Staff (docs/08 §4.2): quem mais serve, quem mais desmarca, quem responde, quem nunca responde
// e quem está há 2 ou mais eventos seguidos do próprio polo sem servir.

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
  /** Sequência atual de eventos do polo sem servir. Polo e função filtram; período e busca não. */
  semServir: PessoaSemServirNoRecorte[];
};

export async function carregarDashboardDoStaff(pedido: PedidoDaDashboardDoStaff, agora: Date): Promise<DashboardDoStaff> {
  const consulta = criarConsultaIndicadores(await bancoParaLeitura());
  const hoje = dataEmSaoPaulo(agora);
  const periodo = lerPeriodoDoStaff(pedido.periodo, hoje);
  // Uma onda só. A VPS fica a ~115 ms do banco: nada aqui espera a consulta anterior.
  // Antes: 4 selects (staff + polos, tipos e funções de opcoes). Agora: esses 4 e mais a agregação da sequência.
  const [staff, opcoes, base] = await Promise.all([
    consulta.staff({ de: periodo.de, ate: periodo.ate }, agora),
    consulta.opcoes(),
    consulta.sequenciaSemServir(),
  ]);
  const filtros = lerFiltrosDoStaff(pedido, opcoes);
  const semServir = quemEstaHaEventosSeguidosSemServir(base.pessoas, base.eventos, base.serviram, agora);
  return {
    ...montarIndicadoresDoStaff(staff, filtros),
    semServir: semServirNoRecorte(semServir, staff, filtros),
    periodo,
    filtros,
    opcoes: { polos: opcoes.polos, funcoes: opcoes.funcoes },
    totalDoStaff: staff.length,
    hoje,
  };
}
