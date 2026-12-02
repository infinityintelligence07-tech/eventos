import { CalendarCheck, Check, ChevronRight, CircleAlert, CircleCheck, CircleDashed, Clock, FilePlus, type LucideIcon, MessageCircle, PartyPopper, Plane, Receipt, RefreshCw, Send, TriangleAlert, Undo2, Users } from "lucide-react";
import Link from "next/link";

import type { AreaDaFila, FilaDoInicio, GrupoDaFila, PendenciaDaFila, TomDaFila } from "@/fluxos/inicio";

import { Aviso } from "../../_componentes/ui/aviso";
import { CARTAO, LINK_QUE_COBRE, TITULO_DE_SECAO } from "../../_componentes/ui/classes";
import { EstadoVazio } from "../../_componentes/ui/estados";
import { Chip, type TomDoChip } from "../../_componentes/ui/situacao";
import { BarraDeVagas, textoDasVagas } from "./barra-de-vagas";

const ICONE_DA_AREA: Record<AreaDaFila, LucideIcon> = {
  escalas: Users,
  disponibilidade: CalendarCheck,
  voos: Plane,
  copys: MessageCircle,
  custos: Receipt,
  sincronizacao: RefreshCw,
  outras: CircleAlert,
};

/** Nas linhas de trilha, o ícone diz o que falta fazer: criar, enviar, corrigir ou aprovar. */
const ICONE_DA_ETAPA: Record<NonNullable<PendenciaDaFila["trilha"]>["etapa"], LucideIcon> = { criar: FilePlus, enviar: Send, corrigir: Undo2, aprovar: CircleCheck };

/** O que cada área acompanha (a explicação do cartão antigo): vira a dica dos nomes na faixa "Em dia". */
const EXPLICACAO: Record<string, string> = {
  "comunicacao-falta-dado": "Copys que só podem ser enviadas quando o dado for preenchido.",
  "comunicacao-desatualizadas": "Copys em que os dados mudaram depois do envio.",
  "trilhas-a-enviar": "Escalas liberadas que o time ainda precisa criar, enviar ou corrigir, cada uma com o seu prazo.",
  "trilhas-a-aprovar": "Escalas enviadas, esperando a decisão da líder.",
  "pedidos-com-impedimento": "Pedidos em que a agência avisou que não consegue comprar como foi pedido.",
  "eventos-sem-codigo": "Eventos sem polo cadastrado ou com código repetido no IAM Control.",
  "custos-para-auditar": "Solicitações de custo esperando aprovação do time.",
  "custos-criticos": "Solicitações com alerta crítico de consumo ou distância.",
  "voos-a-pedir": "Eventos que entraram no prazo do aviso e ainda não têm nenhum pedido de voo à agência.",
  "compras-a-aprovar": "Compras que a agência registrou e o time ainda não conferiu.",
  "pedidos-alterados": "Pedidos mudados pelo time depois da emissão, esperando novo retorno da agência.",
  "disponibilidade.enquetes-fechando": "Enquetes de disponibilidade que fecham em até 3 dias.",
};

const NOME_DO_GRUPO: Record<GrupoDaFila, string> = { hoje: "Hoje e atrasadas", semana: "Esta semana", depois: "Próximas semanas" };

const AZULEJO: Record<TomDaFila, string> = {
  perigo: "bg-[var(--ds-red-soft)] text-[var(--ds-red-deep)]",
  atencao: "bg-[var(--ds-orange-soft)] text-[var(--ds-orange-deep)]",
  neutro: "bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)]",
};
const AZULEJO_SEM_PRAZO = "bg-[var(--ds-surface-2)] text-[var(--ds-label-2)]";

const TOM_DO_CHIP: Record<TomDaFila, TomDoChip> = { perigo: "perigo", atencao: "atencao", neutro: "neutro" };
const COR_DA_BARRA: Record<TomDaFila, string> = { perigo: "bg-[var(--ds-red)]", atencao: "bg-[var(--ds-orange)]", neutro: "bg-[var(--ds-brand)]" };

function iconeDaEtiqueta(linha: PendenciaDaFila): LucideIcon {
  if (linha.urgencia === "critica") return TriangleAlert;
  return linha.vence === null ? CircleDashed : Clock;
}

function Linha({ linha, ultima }: { linha: PendenciaDaFila; ultima: boolean }) {
  const IconeDaArea = linha.trilha ? ICONE_DA_ETAPA[linha.trilha.etapa] : ICONE_DA_AREA[linha.area];
  const IconeDaEtiqueta = iconeDaEtiqueta(linha);
  const semPrazo = linha.vence === null && !linha.urgencia;
  return (
    <li className={`relative flex items-center gap-3.5 rounded-[10px] py-3.5 hover:bg-[var(--ds-fill-4)] ${ultima ? "" : "border-b border-[var(--ds-separator)]"}`}>
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ${semPrazo ? AZULEJO_SEM_PRAZO : AZULEJO[linha.tom]}`}>
        <IconeDaArea size={20} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        {/* O link cobre a linha inteira; a ação à direita é só o rótulo visível dele. */}
        <Link href={linha.href} className={`text-[14px] font-semibold text-[var(--ds-label)] ${LINK_QUE_COBRE}`}>
          {linha.titulo}
          <span className="sr-only">. {linha.acao}</span>
        </Link>
        {linha.detalhe && <p className="mt-0.5 text-[13px] text-[var(--ds-label-2)]">{linha.detalhe}</p>}
      </div>
      {linha.vagas && (
        <div className="hidden w-[104px] shrink-0 @[640px]:block">
          <BarraDeVagas preenchidas={linha.vagas.preenchidas} total={linha.vagas.total} cor={COR_DA_BARRA[linha.tom]} />
          <p className="mt-2 text-[12px] tabular-nums text-[var(--ds-label-2)]">{textoDasVagas(linha.vagas.preenchidas, linha.vagas.total)}</p>
        </div>
      )}
      <span className="shrink-0">
        <Chip tom={TOM_DO_CHIP[linha.tom]} icone={<IconeDaEtiqueta size={14} aria-hidden />}>
          {linha.etiqueta}
        </Chip>
      </span>
      <span aria-hidden className="hidden w-[132px] shrink-0 items-center justify-end gap-1 text-right text-[13px] font-semibold normal-case text-[var(--ds-tint-text)] @[560px]:flex">
        {linha.acao}
        <ChevronRight size={14} />
      </span>
    </li>
  );
}

function FiltroPorArea({ rotulo, quantidade, href, ativo }: { rotulo: string; quantidade: number; href: string; ativo: boolean }) {
  return (
    <Link
      href={href}
      aria-current={ativo ? "true" : undefined}
      className={`inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-medium ${
        ativo ? "bg-[var(--ds-brand)] text-white" : "border border-[var(--ds-separator-strong)] bg-[var(--ds-surface)] text-[var(--ds-label)] hover:bg-[var(--ds-surface-2)]"
      }`}
    >
      {rotulo}
      <span className={`text-[12px] font-semibold tabular-nums ${ativo ? "text-white/80" : "text-[var(--ds-label-2)]"}`}>{quantidade}</span>
    </Link>
  );
}

/**
 * "Precisa de ação" (doc 08 §4): uma fila só, do mais urgente para o menos, no lugar dos cartões por assunto. As escalas
 * entram por trilha e etapa, cada linha no prazo daquela etapa. O que não tem pendência vai para a faixa "Em dia", no fim.
 */
export function FilaDeAcao({ fila, area }: { fila: FilaDoInicio; area: AreaDaFila | null }) {
  const grupos = fila.grupos
    .map((grupo) => ({ ...grupo, linhas: area ? grupo.linhas.filter((linha) => linha.area === area) : grupo.linhas }))
    .filter((grupo) => grupo.linhas.length > 0);
  return (
    <section aria-labelledby="precisa-de-acao" className={`${CARTAO} @container min-w-0 p-5 md:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="precisa-de-acao" className={`flex items-center gap-2.5 ${TITULO_DE_SECAO}`}>
          Precisa de ação
          <span
            className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold tabular-nums ${
              fila.total > 0 ? "bg-[var(--ds-orange-soft)] text-[var(--ds-orange-deep)]" : "bg-[var(--ds-green-soft)] text-[var(--ds-green-deep)]"
            }`}
          >
            {fila.total}
            <span className="sr-only">{fila.total === 1 ? " pendência" : " pendências"}</span>
          </span>
        </h2>
        {fila.total > 0 && <p className="text-[12px] text-[var(--ds-label-2)]">Pelo prazo de cada etapa</p>}
      </div>

      {fila.areas.length > 1 && (
        <nav aria-label="Filtrar pendências por área" className="mt-4 flex flex-wrap gap-2">
          <FiltroPorArea rotulo="Todas" quantidade={fila.total} href="/inicio" ativo={area === null} />
          {fila.areas.map((opcao) => (
            <FiltroPorArea key={opcao.area} rotulo={opcao.rotulo} quantidade={opcao.quantidade} href={`/inicio?area=${opcao.area}`} ativo={area === opcao.area} />
          ))}
        </nav>
      )}

      {fila.falhas.length > 0 && (
        <div className="mt-4 grid gap-2">
          {fila.falhas.map((falha) => (
            <Aviso key={falha.origem} tom="perigo" alerta>
              Não foi possível carregar as pendências de {falha.nome}. Tente de novo; se continuar, o banco de dados pode estar fora do ar.
            </Aviso>
          ))}
        </div>
      )}

      {grupos.length === 0 && fila.falhas.length === 0 && (
        <EstadoVazio icone={<PartyPopper size={32} aria-hidden />} titulo={area ? "Nenhuma pendência nesta área." : "Nenhuma pendência. Tudo em dia por aqui."} />
      )}

      {grupos.map((grupo) => (
        <section key={grupo.grupo} aria-labelledby={`fila-${grupo.grupo}`} className="mt-5">
          <h3 id={`fila-${grupo.grupo}`} className="flex items-center gap-4 text-[11px] font-semibold tracking-[0.06em] text-[var(--ds-label-2)]">
            {NOME_DO_GRUPO[grupo.grupo]}
            <span aria-hidden className="h-px flex-1 bg-[var(--ds-separator)]" />
          </h3>
          <ul className="mt-1">
            {grupo.linhas.map((linha, indice) => (
              <Linha key={linha.chave} linha={linha} ultima={indice === grupo.linhas.length - 1} />
            ))}
          </ul>
        </section>
      ))}

      {area === null && fila.emDia.length > 0 && (
        <section aria-labelledby="em-dia" className="mt-5 rounded-[12px] border border-[color-mix(in_srgb,var(--ds-green)_30%,transparent)] bg-[color-mix(in_srgb,var(--ds-green)_6%,var(--ds-surface))] px-4 py-3.5">
          <h3 id="em-dia" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
            <span className="flex items-center gap-2 font-semibold tracking-[0.02em] text-[var(--ds-green-deep)]">
              <CircleCheck size={18} aria-hidden />
              Em dia
            </span>
            <span className="font-normal text-[var(--ds-label-2)]">{fila.emDia.length === 1 ? "1 área sem nenhuma pendência" : `${fila.emDia.length} áreas sem nenhuma pendência`}</span>
          </h3>
          <ul className="mt-3 flex flex-wrap gap-2">
            {fila.emDia.map((item) => (
              <li
                key={item.chave}
                title={item.explicacao ?? EXPLICACAO[item.chave]}
                className="inline-flex h-[26px] items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--ds-green)_35%,transparent)] bg-[var(--ds-surface)] px-2.5 text-[12px] font-medium text-[var(--ds-label)]"
              >
                <Check size={13} aria-hidden className="text-[var(--ds-green-deep)]" />
                {item.titulo}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
