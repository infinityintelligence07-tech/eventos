import { type LucideIcon, TrendingDown, TrendingUp } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { AbasDaPagina, CARTAO } from "@/app/(time)/_componentes/ui";

/** As visões da Dashboard: a geral, a do staff e uma por perfil (doc 08 §4.1 a §4.6). Todas aparecem para todo o time. */
export function AbasDaDashboard() {
  return (
    <AbasDaPagina
      rotulo="Visões da Dashboard"
      abas={[
        { href: "/dashboard", rotulo: "Geral", exata: true },
        { href: "/dashboard/staff", rotulo: "Staff" },
        { href: "/dashboard/operacional", rotulo: "Operacional" },
        { href: "/dashboard/tatico", rotulo: "Tático" },
        { href: "/dashboard/agencia", rotulo: "Agência" },
      ]}
    />
  );
}

/** "segunda-feira, 30/11/2026" (fuso do time), para o subtítulo das abas de "agora". */
export function diaPorExtenso(dia: string): string {
  const semana = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "long" }).format(new Date(`${dia}T12:00:00Z`));
  return `${semana}, ${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}`;
}

export type Parametros = Record<string, string | string[] | undefined>;

export const texto = (valor: string | string[] | undefined): string | undefined => (typeof valor === "string" ? valor : undefined);

/** Endereço da própria tela com os parâmetros atuais e as mudanças pedidas (nulo tira o parâmetro). */
export function enderecoCom(caminho: string, parametros: Parametros, mudancas: Record<string, string | null>, ancora?: string): string {
  const proximos = new URLSearchParams();
  for (const [nome, valor] of Object.entries(parametros)) {
    if (typeof valor === "string" && valor) proximos.set(nome, valor);
  }
  for (const [nome, valor] of Object.entries(mudancas)) {
    if (valor) proximos.set(nome, valor);
    else proximos.delete(nome);
  }
  const consulta = proximos.toString();
  return `${caminho}${consulta ? `?${consulta}` : ""}${ancora ? `#${ancora}` : ""}`;
}

export type VariacaoDoNumero = {
  /** "+6 vs. out" */
  texto: string;
  sentido: "subiu" | "desceu";
  /** Verde quando a mudança é boa, laranja quando pede atenção, neutro quando não é nem uma coisa nem outra. */
  tom: "bom" | "atencao" | "neutro";
};

const TOM_DA_VARIACAO: Record<VariacaoDoNumero["tom"], string> = {
  bom: "text-[var(--ds-green-deep)]",
  atencao: "text-[var(--ds-orange-deep)]",
  neutro: "text-[var(--ds-label-2)]",
};

/** "+6 vs. out", ou nada quando não mudou. `subirEBom` diz a cor: custo que sobe é atenção, escala feita que sobe é bom. */
export function variacao(atual: number, anterior: number, rotuloDoAnterior: string, subirEBom: boolean | null, formatar: (diferenca: number) => string = String): VariacaoDoNumero | null {
  if (atual === anterior) return null;
  const subiu = atual > anterior;
  return {
    texto: `${subiu ? "+" : "−"}${formatar(Math.abs(atual - anterior))} vs. ${rotuloDoAnterior}`,
    sentido: subiu ? "subiu" : "desceu",
    tom: subirEBom === null ? "neutro" : subiu === subirEBom ? "bom" : "atencao",
  };
}

/** Número do topo: o valor, a unidade ao lado e, embaixo, o que ele quer dizer e a comparação com o período anterior. */
export function NumeroDaDashboard({
  icone: Icone,
  rotulo,
  valor,
  unidade,
  detalhe,
  variacao: mudanca,
  tom = "neutro",
}: {
  icone: LucideIcon;
  rotulo: string;
  valor: string;
  unidade?: string;
  detalhe: ReactNode;
  variacao?: VariacaoDoNumero | null;
  tom?: "neutro" | "atencao";
}) {
  const azulejo = tom === "atencao" ? "bg-[var(--ds-orange-soft)] text-[var(--ds-orange-deep)]" : "bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)]";
  return (
    <div className={`${CARTAO} px-5 pt-5 pb-3`}>
      <div className="flex items-start gap-3.5">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${azulejo}`}>
          <Icone size={20} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium text-[var(--ds-label-2)]">{rotulo}</p>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-[28px] font-semibold leading-[1.2] tracking-[-0.02em] tabular-nums">{valor}</span>
            {unidade && <span className="text-[13px] font-normal text-[var(--ds-label-2)]">{unidade}</span>}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[var(--ds-separator)] pt-2.5 text-[12px]">
        <p className="text-[var(--ds-label-2)]">{detalhe}</p>
        {mudanca && (
          <p className={`flex items-center gap-1 font-medium tabular-nums ${TOM_DA_VARIACAO[mudanca.tom]}`}>
            {mudanca.sentido === "subiu" ? <TrendingUp size={14} aria-hidden /> : <TrendingDown size={14} aria-hidden />}
            {mudanca.texto}
          </p>
        )}
      </div>
    </div>
  );
}

/** Barra fina de proporção (parte de um total). A cor vem de quem usa. */
export function BarraDeProporcao({ parte, total, cor, className = "" }: { parte: number; total: number; cor: string; className?: string }) {
  const largura = total > 0 ? `${Math.min(100, Math.max(parte > 0 ? 2 : 0, Math.round((parte / total) * 100)))}%` : "0%";
  return (
    <div aria-hidden className={`h-1.5 overflow-hidden rounded-full bg-[var(--ds-surface-3)] ${className}`}>
      <div className={`h-full rounded-full ${cor}`} style={{ width: largura }} />
    </div>
  );
}

/** Linha "rótulo ........ valor" dos cartões de resumo. */
export function LinhaDeResumo({ rotulo, valor, tom = "neutro" }: { rotulo: string; valor: ReactNode; tom?: "neutro" | "atencao" }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[13px]">
      <dt className="text-[var(--ds-label-2)]">{rotulo}</dt>
      <dd className={`text-right font-medium tabular-nums ${tom === "atencao" ? "text-[var(--ds-orange-deep)]" : "text-[var(--ds-label)]"}`}>{valor}</dd>
    </div>
  );
}

/** Link de texto "Ver todos ›" do canto dos cartões. */
export function LinkDoCartao({ href, children, scroll }: { href: string; children: ReactNode; scroll?: boolean }) {
  return (
    <Link href={href} scroll={scroll} className="text-[13px] font-medium text-[var(--ds-tint-text)] hover:underline">
      {children}
    </Link>
  );
}

const REAIS_SEM_CENTAVOS = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

/** R$ 48.320 (sem centavos: são totais). */
export function reais(centavos: number): string {
  return REAIS_SEM_CENTAVOS.format(Math.round(centavos / 100));
}

const UMA_CASA = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 1 });

/** "48,3 mil" a partir de mil reais; abaixo disso, "R$ 620". Para rótulos curtos de gráfico. */
export function reaisCurto(centavos: number): string {
  const valor = centavos / 100;
  return valor >= 1000 ? `${UMA_CASA.format(valor / 1000)} mil` : reais(centavos);
}
