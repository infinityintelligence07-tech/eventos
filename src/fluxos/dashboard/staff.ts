import { bancoParaLeitura } from "@/fluxos/_base";
import { ordenarFuncoes } from "@/modules/escala";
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
  ordenarSemServir,
  type PessoaSemServir,
  TETO_DO_BLOCO_SEM_SERVIR,
  verTodasSemServir,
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
  semServir?: string | string[] | null;
};

export type DashboardDoStaff = IndicadoresDoStaff & {
  periodo: PeriodoDoStaff;
  filtros: FiltrosDoStaff;
  opcoes: Pick<OpcoesDosIndicadores, "polos" | "funcoes">;
  /** Staff ativo cadastrado, sem filtro: separa "ninguém cadastrado" de "ninguém com esses filtros". */
  totalDoStaff: number;
  /** Dia de hoje em São Paulo (AAAA-MM-DD). */
  hoje: string;
  /** Quem entra no bloco, já na ordem. No máximo 8, salvo `semServir=todos`. */
  semServir: PessoaSemServir[];
  /** Total do recorte (polo e função), antes do teto de 8. */
  totalSemServir: number;
};

export async function carregarDashboardDoStaff(pedido: PedidoDaDashboardDoStaff, agora: Date): Promise<DashboardDoStaff> {
  const consulta = criarConsultaIndicadores(await bancoParaLeitura());
  const hoje = dataEmSaoPaulo(agora);
  const periodo = lerPeriodoDoStaff(pedido.periodo, hoje);
  // Uma onda só. A VPS fica a ~115 ms do banco: a sequência não espera o staff nem as opções.
  // Antes da feature: 4 selects. Agora: esses 4 e uma sentença que já devolve só quem entra no bloco.
  const [staff, opcoes, sequencia] = await Promise.all([
    consulta.staff({ de: periodo.de, ate: periodo.ate }, agora),
    consulta.opcoes(),
    consulta.sequenciaSemServir({
      agora,
      poloCodigo: pedido.polo ?? null,
      funcaoCodigo: pedido.funcao ?? null,
      limite: verTodasSemServir(pedido.semServir ?? undefined) ? null : TETO_DO_BLOCO_SEM_SERVIR,
    }),
  ]);
  const filtros = lerFiltrosDoStaff(pedido, { ...opcoes, funcoes: ordenarFuncoes(opcoes.funcoes) });
  const staffNaOrdem = staff.map((pessoa) => ({ ...pessoa, funcoes: ordenarFuncoes(pessoa.funcoes) }));
  return {
    ...montarIndicadoresDoStaff(staffNaOrdem, filtros),
    semServir: ordenarSemServir(sequencia.pessoas),
    totalSemServir: sequencia.total,
    periodo,
    filtros,
    opcoes: { polos: opcoes.polos, funcoes: ordenarFuncoes(opcoes.funcoes) },
    totalDoStaff: staff.length,
    hoje,
  };
}
