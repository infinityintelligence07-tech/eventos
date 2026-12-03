import { RefreshCw } from "lucide-react";
import type { Metadata } from "next";

import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";
import { type AreaDaFila, carregarInicio, type Inicio } from "@/fluxos/inicio";

import { Aviso } from "../_componentes/ui/aviso";
import { BotaoLink } from "../_componentes/ui/botao-link";
import { CabecalhoDaPagina } from "../_componentes/ui/cabecalho";
import { dataCurta, dataEHora, hora } from "../_componentes/ui/formatos";
import { enderecoDoSite } from "../_servidor/endereco-do-site";
import { resumosDaRequisicao } from "../_servidor/pendencias";
import { Atalhos } from "./_componentes/atalhos";
import { FilaDeAcao } from "./_componentes/fila-de-acao";
import { LiberamEmBreve } from "./_componentes/liberam-em-breve";
import { MasterclassesAConcluir } from "./_componentes/masterclasses";
import { NumerosDoTopo } from "./_componentes/numeros";
import { ProximosDias } from "./_componentes/proximos-dias";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Painel de controle" };

type Parametros = { area?: string | string[] };

/** "Segunda-feira, 30 de novembro" (fuso do time). */
function dataPorExtenso(agora: Date): string {
  const texto = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(agora);
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function resumoDasPendencias(fila: Inicio["fila"]): string {
  if (fila.total === 0) return "Nenhuma pendência aberta.";
  const paraHoje = (fila.grupos.find((grupo) => grupo.grupo === "hoje")?.linhas ?? []).reduce((total, linha) => total + linha.quantidade, 0);
  const abertas = fila.total === 1 ? "1 pendência aberta" : `${fila.total} pendências abertas`;
  return paraHoje > 0 ? `${abertas} · ${paraHoje} para hoje` : abertas;
}

/** A hora, quando foi hoje; senão o dia e a hora. */
function quandoSincronizou(instante: Date | null, hoje: string): string {
  if (!instante) return "Turmas do IAM Control ainda não sincronizadas";
  const noDia = dataCurta(instante) === dataCurta(hoje);
  return `Turmas do IAM Control sincronizadas ${noDia ? `às ${hora(instante)}` : `em ${dataEHora(instante)}`}`;
}

export default async function PaginaInicio({ searchParams }: { searchParams: Promise<Parametros> }) {
  await exigirAtor();
  const agora = new Date();
  const [inicio, parametros, site] = await Promise.all([carregarInicio(agora, await resumosDaRequisicao()), searchParams, enderecoDoSite()]);
  const pedida = typeof parametros.area === "string" ? parametros.area : null;
  // Área da URL que não tem pendência (ou não existe) mostra a fila inteira.
  const area: AreaDaFila | null = inicio.fila.areas.find((opcao) => opcao.area === pedida)?.area ?? null;
  const sincronizacaoEmDia = inicio.ultimaSincronizacao !== null && !inicio.sincronizacaoAtrasada;

  return (
    <>
      <CabecalhoDaPagina
        migalha={<p className="mb-1 text-[13px] text-[var(--ds-label-2)]">{dataPorExtenso(agora)}</p>}
        titulo="Painel de controle"
        subtitulo={resumoDasPendencias(inicio.fila)}
        acoes={
          <>
            <p className="flex items-center gap-2 self-center text-[13px] text-[var(--ds-label-2)]">
              <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${sincronizacaoEmDia ? "bg-[var(--ds-green)]" : "bg-[var(--ds-orange)]"}`} />
              {quandoSincronizou(inicio.ultimaSincronizacao, inicio.hoje)}
            </p>
            <BotaoLink href="/inicio" icone={<RefreshCw size={18} aria-hidden />}>
              Atualizar
            </BotaoLink>
          </>
        }
      />

      {inicio.sincronizacaoAtrasada && inicio.ultimaSincronizacao && (
        <Aviso tom="atencao" className="mb-4">
          As turmas do IAM Control não são atualizadas desde {dataEHora(inicio.ultimaSincronizacao)}. Os dados de eventos podem estar desatualizados.
        </Aviso>
      )}

      <NumerosDoTopo numeros={inicio.numeros} />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_384px]">
        <FilaDeAcao fila={inicio.fila} area={area} />
        <div className="grid min-w-0 gap-4">
          {inicio.liberamEmBreve && <LiberamEmBreve itens={inicio.liberamEmBreve} />}
          <ProximosDias hoje={inicio.hoje} semana={inicio.proximos7Dias} />
          {inicio.masterclasses && <MasterclassesAConcluir masterclasses={inicio.masterclasses} />}
          <Atalhos linkDoCadastro={site ? `${site}/meu-cadastro` : null} />
        </div>
      </div>
    </>
  );
}
