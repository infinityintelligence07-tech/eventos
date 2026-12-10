import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { situacaoDaEscrita } from "@/fluxos/_base";
import { permissoesDoAtor } from "@/app/(time)/_servidor/usuario-atual";
import { carregarMontagem, carregarTrilhasDoEvento, equipePorTrilha, type MontagemDaEscala, sugerirPessoas, textoDoDescontoDoApoio, type TrilhaDoEvento } from "@/fluxos/escalas";
import { dicaDaContagem, resumoDaBarra as textoDaBarra, textoDaPendencia } from "@/modules/escala";
import { carregarCaronas, carregarPedidosParaRevisar, carregarVoosDeQuemVaiDeAviao, type PedidoParaRevisar, type VooDeQuemVaiDeAviao } from "@/fluxos/logistica";

import { Aviso, FaixaSomenteLeitura } from "../../../_componentes/ui/aviso";
import { BotaoLink } from "../../../_componentes/ui/botao-link";
import { Cartao } from "../../../_componentes/ui/cartao";
import { SecaoRecolhivel } from "../../../_componentes/ui/secao-recolhivel";
import { tituloComContagem } from "../../../_componentes/ui/secao-recolhivel-logica";
import { TITULO_DE_SECAO } from "../../../_componentes/ui/classes";
import { EstadoVazio } from "../../../_componentes/ui/estados";
import { dataCurta, dataEHora, periodo } from "../../../_componentes/ui/formatos";
import { SecaoDeCaronas } from "../../../logistica/_componentes/secao-de-caronas";
import { RecarregarPagina } from "../_componentes/recarregar-pagina";
import { etapasNaTela } from "../_etapas/carregar";
import { BarraDaEtapa, CabecalhoDaEtapa, ConferenciaDaEtapa, etapaDa, EtapaTravada } from "../_etapas/etapa";
import { etapaDaUrl, hrefDaEscalaDoEvento, hrefDaEtapa } from "../_etapas/rotas";
import { AdicionarFuncao } from "./_componentes/adicionar-funcao";
import { BarraDaEscala, type SituacaoDaBarra } from "./_componentes/barra-da-escala";
import { EquipeDaFuncao } from "./_componentes/equipe-da-funcao";
import { EquipeDaTrilha } from "./_componentes/equipe-da-trilha";
import { PainelDeSugestoes } from "./_componentes/painel-de-sugestoes";
import { PrazosDasTrilhas } from "./_componentes/prazos-das-trilhas";
import { VagasPorFuncao } from "./_componentes/vagas-por-funcao";
import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Escala" };

type Parametros = { params: Promise<{ eventoId: string }>; searchParams: Promise<{ vaga?: string; aviao?: string; montar?: string; etapa?: string }> };

const ROTULO_DO_HISTORICO: Record<string, string> = {
  ENVIADA_APROVACAO: "Enviada para aprovação",
  APROVADA: "Aprovada",
  CONCLUIDA: "Concluída, sem aprovação (Masterclass)",
  DEVOLVIDA: "Não aprovada",
  REABERTA: "Reaberta",
  COMUNICADA: "Comunicada",
  STATUS_RECALCULADO: "Situação refeita (mudou quem vai de avião)",
};

/** A véspera do evento: a ida sugerida para quem vai de avião. */
const vespera = (dia: string) => new Date(Date.parse(`${dia}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** As conferências do envio de uma trilha: as da escala inteira, mais ter alguém de avião na trilha com voo. */
function envioDaTrilha(montagem: MontagemDaEscala, trilha: TrilhaDoEvento, semClassificacao: number, semVoo: string[]) {
  if (trilha.status !== "EM_MONTAGEM" && trilha.status !== "DEVOLVIDA") return null;
  const { envio, vagasAbertas } = montagem.resumo;
  const motivos = envio.pode ? [] : [...envio.motivos];
  if (trilha.pessoas === 0) motivos.push(trilha.tipo === "COM_VOO" ? "Adicione quem vai de avião antes de enviar esta escala." : "Adicione as pessoas desta escala antes de enviar.");
  // O voo de todo mundo precisa estar preenchido: é o que a líder aprova e o que vai para a agência.
  if (trilha.tipo === "COM_VOO" && semVoo.length > 0) motivos.push(`Preencha o voo de ${semVoo.length <= 3 ? semVoo.join(", ") : `${semVoo.slice(0, 3).join(", ")} e mais ${semVoo.length - 3}`}.`);
  // As vagas são da escala inteira e quem as completa é a trilha sem voo: o aviso de vaga aberta fica com ela.
  return { statusEsperado: trilha.status, motivos, vagasAbertas: trilha.tipo === "SEM_VOO" ? vagasAbertas : 0, semClassificacao: trilha.tipo === "SEM_VOO" ? semClassificacao : 0 };
}

function situacaoDaBarra(
  montagem: MontagemDaEscala,
  escreve: boolean,
  permissoes: { aprovar: boolean; reabrir: boolean },
): SituacaoDaBarra {
  if (!escreve || montagem.encerrado) return { tipo: "SO_LEITURA" };
  const status = montagem.evento.statusEscala;
  switch (status) {
    case "RASCUNHO":
    case "DEVOLVIDA": {
      const { envio } = montagem.resumo;
      return {
        tipo: "MONTANDO",
        statusEsperado: status,
        pode: envio.pode,
        motivos: envio.pode ? [] : envio.motivos,
        vagasAbertas: montagem.resumo.vagasAbertas,
        semAprovacao: montagem.evento.tipoSigla === "MC",
      };
    }
    case "AGUARDANDO_APROVACAO":
      return { tipo: "COM_A_LIDER", podeAprovar: permissoes.aprovar };
    case "APROVADA":
    case "COMUNICADA":
      return { tipo: "APROVADA", statusEsperado: status, podeReabrir: permissoes.reabrir };
    case "SEM_ESCALA":
      return { tipo: "SO_LEITURA" };
    default: {
      const desconhecido: never = status;
      throw new Error(`status de escala desconhecido: ${String(desconhecido)}`);
    }
  }
}

function resumoDaBarra(montagem: MontagemDaEscala): { segmentos: string[]; dica?: string } {
  const semConfirmar = montagem.linhas.filter((linha) => !linha.confirmada).length + montagem.resumo.pendencias.length;
  return { segmentos: textoDaBarra(montagem.resumo, semConfirmar).split(" · "), dica: dicaDaContagem(montagem.resumo.pessoas, montagem.resumo.preenchidas) };
}

export default async function PaginaEscalaDoEvento({ params, searchParams }: Parametros) {
  await exigirAtor();
  const [{ eventoId }, { vaga, aviao, montar, etapa: etapaPedida }] = await Promise.all([params, searchParams]);
  const agora = new Date();
  // Evento: a escala anda por trilha (com voo e sem voo). Masterclass não tem trilha: continua com a escala inteira.
  const asTrilhas = carregarTrilhasDoEvento(eventoId, agora);
  // A trilha em etapas (docs/08 §5.1): esta tela serve Vagas, Escala, Aprovação, Escala de avião e Aprovação do avião. Sem etapa na
  // URL, vai para a etapa em que o evento está. Masterclass não tem trilha e mostra tudo, como antes.
  const etapaPedidaNaUrl = etapaDaUrl("escala", etapaPedida);
  if (!etapaPedidaNaUrl) {
    // É por aqui que chegam os links de Escalas, do Painel e do Dashboard, e a tela seria montada duas vezes (uma só
    // para redirecionar). A decisão sai antes de qualquer outra leitura: a trilha é a mesma que o layout já lê.
    const aTrilha = (await asTrilhas)?.trilhas.length ? await etapasNaTela(eventoId) : null;
    if (aTrilha) {
      const destino = new URLSearchParams(Object.entries({ vaga, aviao, montar }).filter((par): par is [string, string] => typeof par[1] === "string"));
      const base = hrefDaEscalaDoEvento(eventoId, [aTrilha.atual, ...aTrilha.emParalelo]);
      redirect(destino.size > 0 ? `${base}&${destino.toString()}` : base);
    }
  }
  // Daqui em diante cada leitura começa assim que tem o que precisa, sem esperar as outras (o servidor fica longe do
  // banco: leitura em fila é tempo de espera somado). Só as caronas esperam a montagem conferir o evento, e os voos,
  // os pedidos para revisar e as etapas dependem de o evento ter trilha.
  const aMontagem = carregarMontagem(eventoId);
  const temTrilha = asTrilhas.then((carregadas) => (carregadas?.trilhas.length ?? 0) > 0);
  const [montagem, escrita, permissoes, doEvento, caronas, voos, revisar, etapas] = await Promise.all([
    aMontagem,
    situacaoDaEscrita(),
    permissoesDoAtor("escala.aprovar", "escala.reabrir"),
    asTrilhas,
    // As caronas do evento são montadas aqui, logo abaixo da equipe (é na escala que se marca quem vai de carona).
    aMontagem.then((carregada) => (carregada ? carregarCaronas(carregada.evento.id, agora) : null)),
    temTrilha.then((sim) => (sim ? carregarVoosDeQuemVaiDeAviao(eventoId) : ([] as VooDeQuemVaiDeAviao[]))),
    temTrilha.then((sim) => (sim ? carregarPedidosParaRevisar({ eventoId }) : ([] as PedidoParaRevisar[]))),
    temTrilha.then((sim) => (sim ? etapasNaTela(eventoId) : null)),
  ]);
  if (!montagem || !caronas) notFound();
  const trilhas = doEvento?.trilhas ?? [];
  const porTrilha = trilhas.length > 0;
  const trilhaDe = (tipo: TrilhaDoEvento["tipo"]) => trilhas.find((trilha) => trilha.tipo === tipo);

  const { evento, resumo } = montagem;
  const etapa = etapas ? etapaPedidaNaUrl : null;
  const daEtapa = etapas && etapa ? etapaDa(etapas, etapa) : null;
  const travada = daEtapa?.estado === "TRAVADA";
  const mostraVagas = !etapa || etapa === "VAGAS";
  const frentesNaTela: TrilhaDoEvento["tipo"][] = !etapa ? ["COM_VOO", "SEM_VOO"] : etapa === "VAGAS" || travada ? [] : etapa === "ESCALA_AVIAO" || etapa === "APROVACAO_AVIAO" ? ["COM_VOO"] : ["SEM_VOO"];
  const caminho = etapa ? hrefDaEtapa(evento.id, etapa) : `/eventos/${evento.id}/escala`;
  // Na etapa Escala, quem vai de avião continua na lista (decisão de 03/12/2026): o voo é preenchido na Escala de avião.
  const aTrilhaComVoo = trilhaDe("COM_VOO");
  const deAviaoNaEscala = etapa === "ESCALA" && aTrilhaComVoo?.aplicavel ? aTrilhaComVoo : null;
  const escreve = escrita.liberada;
  // As vagas mudam enquanto alguma trilha está em montagem; cada pessoa segue a trava da trilha dela.
  const editavel = escreve && (porTrilha ? trilhas.some((trilha) => trilha.editavel) : montagem.editavel);
  const deAviao = aviao === "sim";
  const podeAdicionar = porTrilha ? Boolean(trilhaDe(deAviao ? "COM_VOO" : "SEM_VOO")?.editavel) : true;
  const sugestoes = editavel && podeAdicionar && vaga ? await sugerirPessoas(evento.id, vaga, agora) : null;
  // No bloco com voo entram só os voos de quem saiu da escala ou deixou de ir de avião (data e cancelamento ficam no Resumo).
  const paraRevisar = revisar.filter((pedido) => pedido.tipo === "VOO" && (pedido.motivo === "SAIU_DA_ESCALA" || pedido.motivo === "DEIXOU_DE_VOAR"));
  const varios = montagem.dias.length > 1;
  const codigo = evento.codigo ?? evento.nome;
  const equipe = equipePorTrilha(montagem.linhas, (linha) => (varios ? `${linha.nomeDaFuncao} · ${dataCurta(linha.data)}` : linha.nomeDaFuncao));
  const semClassificacao = doEvento?.semClassificacao ?? 0;
  // Quem vai de avião e ainda não tem o voo preenchido (nem previsto, nem pedido), pelo nome.
  const nomes = new Map(montagem.linhas.flatMap((linha) => linha.convocacoes.map((pessoa) => [pessoa.pessoaId, pessoa.nome] as const)));
  const semVooPreenchido = voos.filter((voo) => voo.situacao === "SEM_DADOS").map((voo) => nomes.get(voo.pessoaId) ?? "pessoa sem nome");

  return (
    <>
      {!escreve && <FaixaSomenteLeitura />}
      {etapas && etapa && (
        <>
          <CabecalhoDaEtapa etapas={etapas} chave={etapa} />
          <EtapaTravada etapas={etapas} chave={etapa} eventoId={evento.id} />
          <ConferenciaDaEtapa etapas={etapas} chave={etapa} />
        </>
      )}
      <div className="mb-5 grid gap-3">
        {evento.status === "CONCLUIDO" && <Aviso tom="neutro">Evento concluído: a escala fica só para consulta.</Aviso>}
        {porTrilha && frentesNaTela.includes("SEM_VOO") && semClassificacao > 0 && trilhaDe("SEM_VOO")?.editavel && (
          <Aviso
            tom="atencao"
            acao={
              <Link href="#equipe-SEM_VOO" className="font-medium text-[var(--ds-tint-text)] hover:underline">
                Ver na equipe
              </Link>
            }
          >
            {semClassificacao === 1 ? "1 pessoa está sem deslocamento definido." : `${semClassificacao} pessoas estão sem deslocamento definido.`} Diga se vai de avião para saber se precisa de voo na etapa
            Escala de avião.
          </Aviso>
        )}
        {!porTrilha && montagem.ultimaDevolucao && (
          <Aviso tom="informacao" titulo={`A líder não aprovou esta escala em ${dataEHora(montagem.ultimaDevolucao.em)}.`}>
            {montagem.ultimaDevolucao.comentario ? `“${montagem.ultimaDevolucao.comentario}”` : "Sem comentário."}
          </Aviso>
        )}
        {!porTrilha && montagem.aguardandoAprovacao && (
          <Aviso
            tom="informacao"
            acao={
              <Link href="/escalas/aprovacao" className="font-medium text-[var(--ds-tint-text)] hover:underline">
                Ver na fila
              </Link>
            }
          >
            Esta escala está com a líder para aprovação. Ela fica travada até a líder decidir.
          </Aviso>
        )}
        {!etapa && (evento.statusEscala === "APROVADA" || evento.statusEscala === "COMUNICADA") && evento.aprovadoEm && (
          <Aviso
            tom="informacao"
            acao={
              porTrilha ? (
                <Link href={`/eventos/${evento.id}/comunicacao`} className="font-medium text-[var(--ds-tint-text)] hover:underline">
                  Ir para Comunicação
                </Link>
              ) : undefined
            }
          >
            {evento.tipoSigla === "MC" ? "Escala concluída" : porTrilha ? "Tudo aprovado: a escala do evento ficou aprovada" : "Escala aprovada"} em {dataEHora(evento.aprovadoEm)}
            {evento.aprovadoPor ? ` por ${evento.aprovadoPor}` : ""}.{" "}
            {evento.tipoSigla === "MC"
              ? "Para trocar pessoas ou vagas, reabra a escala e conclua de novo."
              : porTrilha
                ? "Para trocar pessoas ou vagas, a líder reabre a parte de quem muda (a escala de avião ou a escala)."
                : "Para trocar pessoas ou vagas, reabra a escala e envie para aprovação de novo."}
          </Aviso>
        )}
        {mostraVagas && resumo.pendencias.some((pendencia) => pendencia.motivo === "FALTA_FILA") && (
          <Aviso
            tom="atencao"
            acao={
              <Link href={`/eventos/${evento.id}#fila`} className="font-medium text-[var(--ds-tint-text)] hover:underline">
                Informar fila
              </Link>
            }
          >
            Falta o número de pessoas na fila. Sem ele, não dá para sugerir as vagas de:{" "}
            {resumo.pendencias
              .filter((pendencia) => pendencia.motivo === "FALTA_FILA")
              .map((pendencia) => pendencia.nomeDaFuncao)
              .join(", ")}
            .
          </Aviso>
        )}
        {mostraVagas && resumo.pendencias.some((pendencia) => pendencia.motivo === "FALTA_PUBLICO") && (
          <Aviso
            tom="atencao"
            acao={
              <Link href={`/eventos/${evento.id}`} className="font-medium text-[var(--ds-tint-text)] hover:underline">
                Informar público
              </Link>
            }
          >
            Falta a expectativa de público. Sem ela, as vagas de líderes não são sugeridas.
          </Aviso>
        )}
        {mostraVagas && resumo.pendencias.some((pendencia) => pendencia.motivo === "FALTA_ESCALADOS") && (
          <Aviso
            tom="atencao"
            acao={<RecarregarPagina />}
          >
            <span aria-live="polite">{textoDaPendencia("FALTA_ESCALADOS")}</span>
          </Aviso>
        )}
        {mostraVagas && resumo.sugestoesMudadas.length > 0 && montagem.editavel && (
          <Aviso tom="atencao">
            <span aria-live="polite">
              A sugestão de vagas mudou:{" "}
              {resumo.sugestoesMudadas
                .map((item) => `${item.nomeDaFuncao} agora é ${item.sugerido.toLocaleString("pt-BR")} (confirmado ${item.confirmado.toLocaleString("pt-BR")})`)
                .join("; ")}
              . Ajuste e confirme de novo se quiser seguir a sugestão.
            </span>
          </Aviso>
        )}
        {resumo.regraInvalida && (
          <Aviso tom="perigo" titulo="A regra de vagas deste tipo de evento tem erro.">
            {resumo.regraInvalida.join("; ")}. Corrija em Configurações › Vagas.
          </Aviso>
        )}
      </div>

      {porTrilha && doEvento && !etapa && (
        <section aria-labelledby="prazos-desta-escala" className="mb-6">
          <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 id="prazos-desta-escala" className={TITULO_DE_SECAO}>
              Prazos desta escala
            </h2>
            <p className="text-[13px] text-[var(--ds-label-2)]">A escala de avião e a escala são enviadas e aprovadas separadamente.</p>
          </div>
          <PrazosDasTrilhas trilhas={trilhas} hoje={doEvento.hoje} semClassificacao={semClassificacao} semVoo={doEvento.semVoo} />
        </section>
      )}

      {mostraVagas && (
      <section aria-labelledby="vagas-por-funcao" className="mb-6">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 id="vagas-por-funcao" className={TITULO_DE_SECAO}>
            Vagas por função
          </h2>
        </div>
        <Cartao espacamento="nenhum" className="py-2">
          {montagem.linhas.length === 0 && resumo.pendencias.length === 0 ? (
            <EstadoVazio
              titulo="Este evento ainda não tem vagas."
              acao={editavel ? <AdicionarFuncao eventoId={evento.id} funcoes={montagem.funcoes} primaria /> : undefined}
            >
              {resumo.semRegra ? "Este tipo de evento ainda não tem regra de vagas. " : ""}Adicione as funções e o número de vagas para começar.
            </EstadoVazio>
          ) : (
            <>
              <div className="px-4 pt-2">
                <VagasPorFuncao
                  eventoId={evento.id}
                  editavel={editavel}
                  digitadas={resumo.pendencias.filter((pendencia) => pendencia.motivo === "DIGITAR")}
                  linhas={montagem.linhas.map((linha) => {
                    const pendencia = resumo.pendencias.find((item) => item.funcao === linha.funcao);
                    const aviso = linha.funcao === "STAFF" && resumo.descontoDoStaff ? textoDoDescontoDoApoio(resumo.descontoDoStaff.pessoas, resumo.descontoDoStaff.funcoes) : null;
                    return {
                      id: linha.id,
                      nomeDaFuncao: linha.nomeDaFuncao,
                      data: linha.data,
                      horaInicio: linha.horaInicio,
                      horaFim: linha.horaFim,
                      quantidade: linha.quantidade,
                      origem: linha.origem,
                      confirmada: linha.confirmada,
                      ativas: linha.ativas,
                      sugerido: linha.sugerido,
                      digitada: linha.digitada,
                      explicacao: linha.funcao ? (montagem.explicacoes[linha.funcao] ?? null) : null,
                      aviso,
                      pendencia: !linha.digitada && linha.sugerido === null && pendencia ? textoDaPendencia(pendencia.motivo) : null,
                    };
                  })}
                />
              </div>
              {editavel && (
                <div className="border-t border-[var(--ds-separator)] px-4 pt-2">
                  <AdicionarFuncao eventoId={evento.id} funcoes={montagem.funcoes} />
                </div>
              )}
            </>
          )}
        </Cartao>
      </section>
      )}

      {montagem.linhas.length > 0 && (!etapa || frentesNaTela.length > 0) && (
        <section aria-labelledby="equipe" className="mb-6">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 id="equipe" className={TITULO_DE_SECAO}>
              Equipe
            </h2>
            {/* Quem foi marcado com Hotel aqui é distribuído em quartos na Hospedagem; as caronas ficam logo abaixo. */}
            <BotaoLink href={`/logistica/hospedagem?evento=${evento.id}`} tamanho="pequeno">
              Montar quartos
            </BotaoLink>
          </div>
          {porTrilha && doEvento && (
            <div className="grid grid-cols-1 gap-4">
              {trilhas.filter((trilha) => frentesNaTela.includes(trilha.tipo)).map((trilha) => (
                <EquipeDaTrilha
                  key={trilha.tipo}
                  eventoId={evento.id}
                  codigo={codigo}
                  caminho={caminho}
                  trilha={trilha}
                  grupos={trilha.tipo === "COM_VOO" ? equipe.comVoo : equipe.semVoo}
                  escreve={escreve && !montagem.encerrado}
                  podeAprovar={permissoes["escala.aprovar"]}
                  podeReabrir={permissoes["escala.reabrir"]}
                  envio={escreve ? envioDaTrilha(montagem, trilha, semClassificacao, semVooPreenchido) : null}
                  voos={voos}
                  paraRevisar={paraRevisar}
                  eventoDoVoo={{ rotulo: `${codigo} · ${periodo(evento.dataInicio, evento.dataFim)}`, cidade: doEvento.evento.cidade, dataIda: vespera(evento.dataInicio), dataVolta: evento.dataFim }}
                  aberta={montar === trilha.tipo}
                  semVoo={doEvento.semVoo}
                  hoje={doEvento.hoje}
                  deAviao={deAviaoNaEscala && trilha.tipo === "SEM_VOO" ? { trilha: deAviaoNaEscala, grupos: equipe.comVoo, href: hrefDaEtapa(evento.id, "ESCALA_AVIAO") } : undefined}
                />
              ))}
              {equipe.sairam.length > 0 && (
                <p className="px-1 text-[12px] text-[var(--ds-label-2)]">
                  Saíram da escala:{" "}
                  {equipe.sairam
                    .map((grupo) => `${grupo.titulo}: ${grupo.pessoas.map((pessoa) => (pessoa.status === "RECUSADA" ? `${pessoa.nome} (não pode${pessoa.motivoRecusa ? `: ${pessoa.motivoRecusa}` : ""})` : `${pessoa.nome} (removida)`)).join(", ")}`)
                    .join("; ")}
                  .
                </p>
              )}
            </div>
          )}
          {!porTrilha && (
            <div className="grid grid-cols-1 gap-3">
              {montagem.linhas.map((linha) => (
                <EquipeDaFuncao
                  key={linha.id}
                  eventoId={evento.id}
                  escalaId={linha.id}
                  titulo={varios ? `${linha.nomeDaFuncao} · ${dataCurta(linha.data)}` : linha.nomeDaFuncao}
                  quantidade={linha.quantidade}
                  ativas={linha.ativas}
                  pessoas={linha.convocacoes}
                  editavel={editavel}
                  deslocamentoEditavel={escreve && !montagem.encerrado && !montagem.aguardandoAprovacao}
                  caminho={caminho}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {montagem.linhas.length > 0 && (!etapa || frentesNaTela.includes("SEM_VOO")) && <SecaoDeCaronas dados={caronas} escrita={escreve} />}

      {montagem.aguardandoAprovacao && montagem.pontosDeAtencao.length > 0 && (
        <Cartao id="atencao" titulo="Pontos de atenção para a aprovação" className="mb-6">
          <ul className="list-disc pl-5 text-[14px]">
            {montagem.pontosDeAtencao.map((ponto) => (
              <li key={ponto.texto}>{ponto.texto}</li>
            ))}
          </ul>
        </Cartao>
      )}

      {montagem.historico.length > 0 && (
        <SecaoRecolhivel id="historico" titulo={tituloComContagem("Histórico da escala", montagem.historico.length)} aparencia="cartao">
          <ol className="grid grid-cols-1 gap-1 text-[13px]">
            {montagem.historico.map((registro) => (
              <li key={`${registro.acao}-${registro.criadoEm.toISOString()}`}>
                <span className="font-medium">{ROTULO_DO_HISTORICO[registro.acao] ?? registro.acao}</span> em {dataEHora(registro.criadoEm)}
                {registro.usuario ? ` por ${registro.usuario}` : ""}
                {registro.comentario ? ` — “${registro.comentario}”` : ""}
              </li>
            ))}
          </ol>
        </SecaoRecolhivel>
      )}

      {/* Evento: cada trilha tem o seu botão, no bloco dela. A barra da escala inteira fica só na Masterclass. */}
      {!porTrilha && (
        <BarraDaEscala eventoId={evento.id} codigo={codigo} {...resumoDaBarra(montagem)} situacao={situacaoDaBarra(montagem, escreve, { aprovar: permissoes["escala.aprovar"], reabrir: permissoes["escala.reabrir"] })} />
      )}

      {etapas && etapa && <BarraDaEtapa etapas={etapas} chave={etapa} eventoId={evento.id} />}

      {sugestoes && (
        <PainelDeSugestoes eventoId={evento.id} sugestoes={sugestoes} periodoDoEvento={periodo(evento.dataInicio, evento.dataFim)} caminho={caminho} deAviao={porTrilha && deAviao} />
      )}
    </>
  );
}
