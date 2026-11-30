import Link from "next/link";

import { CARTAO, TITULO_DE_CARTAO } from "@/app/(time)/_componentes/ui";
import type { IndicadoresGerais } from "@/modules/indicadores";
import { MESES, MESES_CURTOS } from "@/modules/indicadores";

import { reais, reaisCurto } from "./comum";
import { escalaDoEixo } from "./eixo";

// Barras empilhadas dos 12 meses (doc 08 §4.1). As três origens somam o total do mês: um eixo só, legenda sempre à
// vista e a mesma conta em tabela para leitor de tela. A cor de cada origem é fixa (globals.css, --viz-1 a 3).

export const ORIGENS_DO_CUSTO = [
  { chave: "staffCentavos", rotulo: "Custos do staff", cor: "bg-[var(--viz-1)]" },
  { chave: "voosCentavos", rotulo: "Voos", cor: "bg-[var(--viz-2)]" },
  { chave: "hospedagemCentavos", rotulo: "Hospedagem", cor: "bg-[var(--viz-3)]" },
] as const;

export function CustosDoAno({ custos, mesSelecionado, enderecoDoMes }: { custos: IndicadoresGerais["custosDoAno"]; mesSelecionado: number | null; enderecoDoMes: (mes: number) => string }) {
  const { topo, marcas } = escalaDoEixo(Math.max(...custos.meses.map((mes) => mes.totalCentavos)));
  return (
    <section aria-labelledby="custos-do-ano-titulo" className={`${CARTAO} min-w-0 p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h2 id="custos-do-ano-titulo" className={TITULO_DE_CARTAO}>
          Custos por mês · {custos.ano}
        </h2>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--ds-label-2)]">
          {ORIGENS_DO_CUSTO.map((origem) => (
            <li key={origem.chave} className="flex items-center gap-1.5">
              <span aria-hidden className={`h-2.5 w-2.5 rounded-[3px] ${origem.cor}`} />
              {origem.rotulo}
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2.5">
        <span className="text-[28px] font-semibold leading-[1.2] tracking-[-0.02em] tabular-nums">{reais(custos.totalCentavos)}</span>
        <span className="text-[13px] font-normal text-[var(--ds-label-2)]">
          no ano{custos.mediaPorMesCentavos !== null && custos.totalCentavos > 0 ? ` · média de ${reais(custos.mediaPorMesCentavos)} por mês` : ""}
        </span>
      </p>

      {topo === 0 ? (
        <p className="mt-6 rounded-[var(--ds-radius-md)] bg-[var(--ds-surface-2)] px-4 py-8 text-center text-[13px] text-[var(--ds-label-2)]">
          Nenhum custo registrado em {custos.ano}.
        </p>
      ) : (
        <div aria-hidden className="mt-5 flex gap-2">
          {/* Eixo: as marcas ficam na mesma altura das linhas de grade (220 px de área + rótulo dos meses embaixo). */}
          <div className="relative h-[220px] w-12 shrink-0 text-right text-[11px] text-[var(--ds-label-3)] tabular-nums">
            {marcas.map((marca) => (
              <span key={marca} className="absolute right-0 translate-y-1/2 whitespace-nowrap" style={{ bottom: `${(marca / topo) * 100}%` }}>
                {marca === 0 ? "R$ 0" : reaisCurto(marca)}
              </span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="relative h-[220px]">
              {marcas.map((marca) => (
                <span
                  key={marca}
                  className={`absolute inset-x-0 border-t ${marca === 0 ? "border-[var(--ds-separator-strong)]" : "border-[var(--ds-separator)]"}`}
                  style={{ bottom: `${(marca / topo) * 100}%` }}
                />
              ))}
              <div className="absolute inset-0 grid grid-cols-12">
                {custos.meses.map((mes) => {
                  const atual = mes.mes === mesSelecionado;
                  const partes = ORIGENS_DO_CUSTO.map((origem) => ({ ...origem, valor: mes[origem.chave] })).filter((parte) => parte.valor > 0);
                  return (
                    <Link
                      key={mes.mes}
                      href={enderecoDoMes(mes.mes)}
                      scroll={false}
                      title={`${MESES[mes.mes - 1]}: ${reais(mes.totalCentavos)}${partes.map((parte) => ` · ${parte.rotulo.toLowerCase()} ${reais(parte.valor)}`).join("")}`}
                      className={`group relative flex items-end justify-center rounded-t-[8px] px-[18%] ${atual ? "bg-[var(--ds-tint-soft)]" : "hover:bg-[var(--ds-fill-4)]"}`}
                    >
                      {mes.totalCentavos > 0 ? (
                        <span className="relative flex w-full max-w-[34px] flex-col-reverse gap-[2px]" style={{ height: `${Math.max(1.5, (mes.totalCentavos / topo) * 100)}%` }}>
                          {partes.map((parte, indice) => (
                            <span key={parte.chave} className={`${parte.cor} min-h-[2px] ${indice === partes.length - 1 ? "rounded-t-[4px]" : ""}`} style={{ flex: `${parte.valor} 1 0` }} />
                          ))}
                          {atual && (
                            <span className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[11px] font-medium text-[var(--ds-label)] tabular-nums">
                              {reaisCurto(mes.totalCentavos)}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="pb-1 text-[11px] text-[var(--ds-label-3)]">—</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
            <div className="mt-1.5 grid grid-cols-12 text-center text-[12px]">
              {custos.meses.map((mes) => (
                <span key={mes.mes} className={mes.mes === mesSelecionado ? "font-medium text-[var(--ds-tint-text)]" : "text-[var(--ds-label-2)]"}>
                  {MESES_CURTOS[mes.mes - 1]}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* A mesma conta em tabela, para leitor de tela (o gráfico acima é só visual). */}
      <table className="sr-only">
        <caption>Custos por mês em {custos.ano}</caption>
        <thead>
          <tr>
            <th scope="col">Mês</th>
            {ORIGENS_DO_CUSTO.map((origem) => (
              <th key={origem.chave} scope="col">
                {origem.rotulo}
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {custos.meses.map((mes) => (
            <tr key={mes.mes}>
              <th scope="row">{MESES[mes.mes - 1]}</th>
              {ORIGENS_DO_CUSTO.map((origem) => (
                <td key={origem.chave}>{reais(mes[origem.chave])}</td>
              ))}
              <td>{reais(mes.totalCentavos)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-4 text-[12px] text-[var(--ds-label-2)]">
        Pelo mês em que o evento começa. Custos do staff: solicitações aprovadas na auditoria. Voos e hospedagem: compras da agência com valor informado.
      </p>
    </section>
  );
}
