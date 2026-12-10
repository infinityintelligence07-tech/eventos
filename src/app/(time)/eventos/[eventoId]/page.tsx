import { Circle, CircleCheck, CircleDot, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { situacaoDaEscrita } from "@/fluxos/_base";
import { carregarConclusaoDoEvento, carregarExcecoesDoEvento, textoDoDescontoDoApoio } from "@/fluxos/escalas";
import { carregarResumoDoEvento } from "@/fluxos/eventos";
import { type Etapa, type SituacaoDaEtapa, textoDaPendencia, textoDePessoas } from "@/modules/escala";

import { Aviso } from "../../_componentes/ui/aviso";
import { BotaoLink } from "../../_componentes/ui/botao-link";
import { Cartao } from "../../_componentes/ui/cartao";
import { EstadoVazio, SomenteLeitura } from "../../_componentes/ui/estados";
import { dataEHora, periodo } from "../../_componentes/ui/formatos";
import { CabecaDaTabela, CelulaDaTabela, ColunaDaTabela, LinhaDaTabela, Tabela } from "../../_componentes/ui/tabela";
import { EscalaELogistica } from "./_componentes/escala-e-logistica";
import { RecarregarPagina } from "./_componentes/recarregar-pagina";
import { ExcecoesNoResumo } from "./_componentes/excecoes-do-evento";
import { PublicoEFila } from "./_componentes/resumo-publico-e-fila";
import { salvarDadosDoEvento } from "./acoes";
import { etapasNaTela } from "./_etapas/carregar";
import { etapaDa } from "./_etapas/etapa";
import { hrefDaEtapa as hrefDaEtapaDaTrilha } from "./_etapas/rotas";
import { exigirAtor, permissoesDoAtor } from "@/app/(time)/_servidor/usuario-atual";

export const dynamic = "force-dynamic";

const STATUS_DO_EVENTO = { PLANEJADO: "Planejado", EM_ANDAMENTO: "Em andamento", CONCLUIDO: "Concluído", CANCELADO: "Cancelado" } as const;

function IconeDaEtapa({ situacao }: { situacao: SituacaoDaEtapa }) {
  switch (situacao) {
    case "FEITA":
      return <CircleCheck size={18} aria-hidden className="text-[var(--ds-green-deep)]" />;
    case "EM_ANDAMENTO":
      return <CircleDot size={18} aria-hidden className="text-[var(--ds-tint-text)]" />;
    case "PENDENCIA":
      return <TriangleAlert size={18} aria-hidden className="text-[var(--ds-orange-deep)]" />;
    case "NAO_COMECOU":
      return <Circle size={18} aria-hidden className="text-[var(--ds-label-2)]" />;
    default: {
      const desconhecida: never = situacao;
      throw new Error(`situação de etapa desconhecida: ${String(desconhecida)}`);
    }
  }
}

function textoDaSituacao(situacao: SituacaoDaEtapa): string {
  switch (situacao) {
    case "FEITA":
      return "concluída";
    case "EM_ANDAMENTO":
      // "Em andamento" é a situação da escala (chip do cabeçalho); a etapa usa outra palavra para não confundir.
      return "iniciada";
    case "PENDENCIA":
      return "com pendência";
    case "NAO_COMECOU":
      return "não começou";
    default: {
      const desconhecida: never = situacao;
      throw new Error(`situação de etapa desconhecida: ${String(desconhecida)}`);
    }
  }
}

function hrefDaEtapa(eventoId: string, etapa: Etapa): string {
  switch (etapa.chave) {
    case "vagas":
    case "escala":
    case "aprovacao":
      return `/eventos/${eventoId}/escala`;
    case "comunicacao":
      return `/eventos/${eventoId}/comunicacao`;
    case "logistica":
      return `/eventos/${eventoId}/logistica`;
    case "custos":
      return `/eventos/${eventoId}/custos`;
    default: {
      const desconhecida: never = etapa.chave;
      throw new Error(`etapa desconhecida: ${String(desconhecida)}`);
    }
  }
}

function Dado({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[12px] text-[var(--ds-label-2)]">{rotulo}</dt>
      <dd className="text-[14px]">{children}</dd>
    </div>
  );
}

function textoDaSugestao(motivo: Parameters<typeof textoDaPendencia>[0] | undefined): string {
  return motivo ? textoDaPendencia(motivo) : "—";
}

export default async function PaginaResumoDoEvento({ params }: { params: Promise<{ eventoId: string }> }) {
  await exigirAtor();
  const { eventoId } = await params;
  // Evento: o passo a passo do topo já é o andamento (docs/08 §5.1). Aqui fica só onde o evento está e o atalho.
  const [resumo, escrita, conclusao, excecoes, permissoes, etapas] = await Promise.all([
    carregarResumoDoEvento(eventoId),
    situacaoDaEscrita(),
    carregarConclusaoDoEvento(eventoId),
    carregarExcecoesDoEvento(eventoId, new Date()),
    permissoesDoAtor("logistica.gerir"),
    etapasNaTela(eventoId),
  ]);
  if (!resumo) notFound();
  const { evento, vagas, andamento, proximoPasso } = resumo;
  const editavel = escrita.liberada && evento.status !== "CANCELADO";
  const atual = etapas?.atual ? etapaDa(etapas, etapas.atual) : null;

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      {/* Exceções primeiro: a data mudou e os pedidos para revisar pedem decisão antes do resto (docs/08 §5). */}
      <ExcecoesNoResumo excecoes={excecoes} podeManter={escrita.liberada && permissoes["logistica.gerir"]} className="lg:col-span-3" />
      {etapas && (
        <Cartao
          id="andamento"
          titulo="Trilha do evento"
          className="lg:col-span-3"
          acoes={
            atual ? (
              <BotaoLink variante="primario" href={hrefDaEtapaDaTrilha(evento.id, atual.chave)}>
                Ir para a etapa {atual.nome}
              </BotaoLink>
            ) : undefined
          }
        >
          <p className="text-[14px]">
            {etapas.concluido ? (
              <>Todas as {etapas.etapas.length} etapas estão concluídas.</>
            ) : (
              <>
                {etapas.feitas} de {etapas.etapas.length} etapas concluídas.{" "}
                {atual && (
                  <>
                    Etapa atual: <span className="sem-caixa-alta font-semibold">{atual.nome}</span> ({atual.legenda.toLowerCase()})
                    {etapas.emParalelo.length > 0 && <>. Também {etapas.emParalelo.length === 1 ? "aberta" : "abertas"}: {etapas.emParalelo.map((chave) => etapaDa(etapas, chave)?.nome).join(" e ")}</>}.
                  </>
                )}
              </>
            )}
          </p>
          <p className="mt-1 text-[12.5px] text-[var(--ds-label-2)]">Cada etapa só abre quando a anterior está concluída. O passo a passo fica no alto de todas as telas do evento.</p>
        </Cartao>
      )}
      {!etapas && (
      <Cartao
        id="andamento"
        titulo="Andamento"
        className="lg:col-span-3"
        acoes={
          <BotaoLink variante="primario" href={`/eventos/${evento.id}/${proximoPasso.aba}`}>
            {proximoPasso.rotulo}
          </BotaoLink>
        }
      >
        <ol className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {andamento.map((etapa) => {
            const conteudo = (
              <>
                <span className="flex items-center gap-2 font-medium">
                  <IconeDaEtapa situacao={etapa.situacao} />
                  {etapa.nome}
                  <span className="sr-only">: {textoDaSituacao(etapa.situacao)}</span>
                </span>
                <span className="mt-0.5 block text-[12px] text-[var(--ds-label-2)]">{etapa.detalhe}</span>
              </>
            );
            return (
              <li key={etapa.chave} className="text-[14px]">
                {etapa.situacao === "PENDENCIA" ? (
                  <Link href={hrefDaEtapa(evento.id, etapa)} className="block hover:underline">
                    {conteudo}
                  </Link>
                ) : (
                  conteudo
                )}
              </li>
            );
          })}
        </ol>
      </Cartao>
      )}

      {!etapas && conclusao && evento.status !== "CANCELADO" && <EscalaELogistica eventoId={evento.id} conclusao={conclusao} masterclass={evento.tipoSigla === "MC"} className="lg:col-span-3" />}

      {vagas.sugestoesMudadas.length > 0 && (
        <Aviso
          tom="atencao"
          className="lg:col-span-3"
          acao={
            <Link href={`/eventos/${evento.id}/escala`} className="font-medium text-[var(--ds-tint-text)] hover:underline">
              Revisar vagas
            </Link>
          }
        >
          <span aria-live="polite">
            A sugestão de vagas mudou:{" "}
            {vagas.sugestoesMudadas
              .map((item) => `${item.nomeDaFuncao} agora é ${item.sugerido.toLocaleString("pt-BR")} (confirmado ${item.confirmado.toLocaleString("pt-BR")})`)
              .join("; ")}
            . Revise em Escala.
          </span>
        </Aviso>
      )}

      <Cartao
        id="dados-da-turma"
        titulo="Dados da turma"
        className="lg:col-span-2"
        explicacao={
          <SomenteLeitura
            origem={`Vem do IAM Control. Atualiza a cada 30 minutos${evento.sincronizadoEm ? ` (última: ${dataEHora(evento.sincronizadoEm)})` : ""}.`}
          />
        }
      >
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Dado rotulo="Tipo">{evento.tipoNome ?? "Não informado"}</Dado>
          <Dado rotulo="Edição">{evento.edicao ?? "Não informada"}</Dado>
          <Dado rotulo="Código">{evento.codigo ?? "Sem código"}</Dado>
          <Dado rotulo="Polo">{evento.poloNome ? `${evento.poloNome}${evento.poloCodigo ? ` (${evento.poloCodigo})` : ""}` : "Não informado"}</Dado>
          <Dado rotulo="Datas">{periodo(evento.dataInicio, evento.dataFim)}</Dado>
          <Dado rotulo="Local">{evento.local ? `${evento.local.nome} · ${evento.local.cidade} (${evento.local.uf})` : "A definir"}</Dado>
          <Dado rotulo="Situação no IAM Control">{STATUS_DO_EVENTO[evento.status]}</Dado>
          <Dado rotulo="Alunos confirmados">{evento.alunosConfirmados ?? "Ainda não informado"}</Dado>
        </dl>
      </Cartao>

      <Cartao id="publico-e-fila" titulo={resumo.usaFila ? "Público e fila" : "Público"}>
        <PublicoEFila
          acao={salvarDadosDoEvento}
          eventoId={evento.id}
          atualizadoEm={evento.atualizadoEm}
          expectativaPublico={evento.expectativaPublico}
          pessoasNaFila={evento.pessoasNaFila}
          publicoOrigem={evento.publicoOrigem}
          usaFila={resumo.usaFila}
          filaPresumida={resumo.filaPresumida}
          mostraTreinador={evento.funcoesHabilitadas.includes("TREINADOR")}
          vagasTreinador={evento.vagasTreinador}
          editavel={editavel}
        />
      </Cartao>

      <div className="lg:col-span-3">
        <h2 className="mb-2 text-[17px] font-semibold tracking-[-0.01em]">Vagas sugeridas</h2>
        {vagas.pessoas !== null && textoDePessoas(vagas.pessoas) && (
          <p className="mb-2 text-[13px] text-[var(--ds-label-2)]">{textoDePessoas(vagas.pessoas)} na escala. Cada função abaixo continua com as vagas dela.</p>
        )}
        {vagas.pendencias.some((pendencia) => pendencia.motivo === "FALTA_ESCALADOS") && (
          <Aviso
            tom="atencao"
            className="mb-3"
            acao={<RecarregarPagina />}
          >
            <span aria-live="polite">{textoDaPendencia("FALTA_ESCALADOS")}</span>
          </Aviso>
        )}
        {vagas.semRegra && vagas.linhas.length === 0 ? (
          <Cartao espacamento="nenhum">
            <EstadoVazio
              titulo="Este tipo de evento ainda não tem regra de vagas."
              acao={
                <BotaoLink href="/configuracoes/vagas" variante="texto">
                  Criar a regra em Configurações
                </BotaoLink>
              }
            >
              Monte a escala digitando o número de cada função ou crie a regra em Configurações.
            </EstadoVazio>
          </Cartao>
        ) : (
          <Tabela
            legenda="Vagas sugeridas pela regra, número confirmado e vagas preenchidas por função"
            larguraMinima="min-w-[640px]"
            rodape={
              <div className="border-t border-[var(--ds-separator)] px-4 py-3">
                <Link href={`/eventos/${evento.id}/escala`} className="text-[14px] font-medium text-[var(--ds-tint-text)] hover:underline">
                  Abrir escala
                </Link>
              </div>
            }
          >
            <CabecaDaTabela>
              <ColunaDaTabela>Função</ColunaDaTabela>
              <ColunaDaTabela numero>Sugerido</ColunaDaTabela>
              <ColunaDaTabela numero>Confirmado</ColunaDaTabela>
              <ColunaDaTabela numero>Preenchidas</ColunaDaTabela>
            </CabecaDaTabela>
            <tbody>
              {vagas.linhas.map((linha) => (
                <LinhaDaTabela key={linha.id}>
                  <CelulaDaTabela cabecalhoDaLinha>{linha.nomeDaFuncao}</CelulaDaTabela>
                  <CelulaDaTabela numero>
                    {linha.digitada ? (
                      "sem sugestão"
                    ) : linha.sugerido !== null ? (
                      <span className="block text-left">
                        {linha.sugerido.toLocaleString("pt-BR")}
                        {linha.funcao === "STAFF" && vagas.descontoDoStaff && (
                          <span className="mt-1 block text-[12px] font-normal">{textoDoDescontoDoApoio(vagas.descontoDoStaff.pessoas, vagas.descontoDoStaff.funcoes)}</span>
                        )}
                      </span>
                    ) : (
                      textoDaSugestao(vagas.pendencias.find((pendencia) => pendencia.funcao === linha.funcao)?.motivo)
                    )}
                  </CelulaDaTabela>
                  <CelulaDaTabela numero>{linha.confirmada ? linha.quantidade : "não confirmado"}</CelulaDaTabela>
                  <CelulaDaTabela numero>
                    {Math.min(linha.ativas, linha.quantidade)} de {linha.quantidade}
                  </CelulaDaTabela>
                </LinhaDaTabela>
              ))}
              {vagas.pendencias.filter((pendencia) => !vagas.linhas.some((linha) => linha.funcao === pendencia.funcao)).map((pendencia) => (
                <LinhaDaTabela key={pendencia.funcao}>
                  <CelulaDaTabela cabecalhoDaLinha>{pendencia.nomeDaFuncao}</CelulaDaTabela>
                  <CelulaDaTabela numero colSpan={3}>
                    {textoDaPendencia(pendencia.motivo)}
                  </CelulaDaTabela>
                </LinhaDaTabela>
              ))}
            </tbody>
          </Tabela>
        )}
      </div>
    </div>
  );
}
