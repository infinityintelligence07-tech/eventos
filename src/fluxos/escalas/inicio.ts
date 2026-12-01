import { bancoParaLeitura, type LinhaDaFila } from "@/fluxos/_base";
import { criarConsultaDaEscala, type EventoDaLista, faltaAprovar, faltaEnviar, liberamEmBreve, nomeDaTrilha, rotuloDoPrazo, type TrilhaDoQuadro } from "@/modules/escala";
import { dataEmSaoPaulo, DIAS_PARA_MONTAR_ESCALA, somarDias } from "@/modules/eventos";

import { EXEMPLOS_NO_INICIO, type ItemDoInicio } from "./comum";
import { carregarQuadroDasTrilhas } from "./quadro";

// Itens das Escalas no Início (docs/07 §7.3 e §4.12). A fila do Painel de controle tem uma linha por trilha e etapa
// (criar, enviar, corrigir e reenviar, aprovar), que vence no prazo daquela etapa, e não mais uma linha por evento que
// vencia no começo dele. Masterclass não tem trilha: continua contada por semana.

const UM_DIA_MS = 24 * 60 * 60 * 1000;
const LIBERAM_EM_BREVE = 4;

const dataCurta = (data: string) => `${data.slice(8, 10)}/${data.slice(5, 7)}`;
const plural = (quantidade: number, um: string, varios: string) => `${quantidade} ${quantidade === 1 ? um : varios}`;
const diasAte = (hoje: string, dia: string) => Math.round((Date.parse(`${dia}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`)) / UM_DIA_MS);
const identificacao = (evento: { codigo: string | null; nome: string }) => evento.codigo ?? evento.nome;
const escala = (eventoId: string) => `/eventos/${eventoId}/escala`;

const TOM = { ATRASADO: "perigo", ATENCAO: "atencao", NO_PRAZO: "neutro" } as const;

const vagasDe = (trilha: TrilhaDoQuadro) => (trilha.evento.vagas > 0 ? `${trilha.evento.preenchidas} de ${trilha.evento.vagas} vagas` : "vagas ainda não definidas");
const deAviao = (trilha: TrilhaDoQuadro) => plural(trilha.pessoas, "pessoa de avião", "pessoas de avião");

/** "até 03/12" enquanto dá tempo; "era até 27/11" depois que passou. */
const ate = (trilha: TrilhaDoQuadro) => `${trilha.pendencia!.dias < 0 ? "era até" : "até"} ${dataCurta(trilha.pendencia!.prazo)}`;

/** O prazo da linha: a data decide o grupo, o texto e a cor seguem a regra das trilhas (o dia do prazo ainda não é atraso). */
function prazoDaLinha(trilha: TrilhaDoQuadro): Pick<LinhaDaFila, "vence" | "urgencia" | "etiqueta" | "tom"> {
  const pendencia = trilha.pendencia!;
  return {
    vence: pendencia.prazo,
    ...(pendencia.situacao === "ATRASADO" ? { urgencia: "critica" as const } : {}),
    etiqueta: rotuloDoPrazo(pendencia),
    tom: TOM[pendencia.situacao],
  };
}

function linhaDeEnvio(trilha: TrilhaDoQuadro): LinhaDaFila {
  const etapa = trilha.estado === "PENDENTE_DE_CRIACAO" ? "criar" : trilha.estado === "DEVOLVIDA" ? "corrigir" : "enviar";
  const comVoo = trilha.tipo === "COM_VOO";
  const detalhe = {
    criar: `Liberada em ${dataCurta(trilha.marcos.liberacao)} · ${comVoo ? "ninguém de avião ainda" : "ninguém na escala ainda"} · ${ate(trilha)}`,
    enviar: comVoo
      ? `${deAviao(trilha)} · ${trilha.voosFaltando > 0 ? `falta o voo de ${trilha.voosFaltando}` : "voos preenchidos"} · ${ate(trilha)}`
      : `${vagasDe(trilha)} · ${ate(trilha)}`,
    corrigir: trilha.devolucao?.motivo ? `Não aprovada: “${trilha.devolucao.motivo}”` : `Não aprovada${trilha.devolucao ? ` em ${dataCurta(trilha.devolucao.em)}` : ""} · ${ate(trilha)}`,
  }[etapa];
  return {
    chave: `trilha-a-enviar-${trilha.chave}`,
    titulo: `${identificacao(trilha.evento)} · trilha ${nomeDaTrilha(trilha.tipo)} · ${etapa === "corrigir" ? "corrigir e reenviar" : etapa}`,
    detalhe,
    href: escala(trilha.evento.id),
    acao: { criar: "Montar escala", enviar: "Continuar escala", corrigir: "Rever escala" }[etapa],
    ...prazoDaLinha(trilha),
    eventoId: trilha.evento.id,
    trilha: { tipo: trilha.tipo, etapa },
  };
}

function linhaDeAprovacao(trilha: TrilhaDoQuadro): LinhaDaFila {
  const desde = trilha.enviadaEm ? `Com a líder desde ${dataCurta(trilha.enviadaEm)}` : "Com a líder";
  return {
    chave: `trilha-a-aprovar-${trilha.chave}`,
    titulo: `${identificacao(trilha.evento)} · trilha ${nomeDaTrilha(trilha.tipo)} · aprovar`,
    detalhe: `${desde} · ${trilha.tipo === "COM_VOO" ? deAviao(trilha) : vagasDe(trilha)} · ${ate(trilha)}`,
    href: "/escalas/aprovacao",
    acao: "Abrir aprovação",
    ...prazoDaLinha(trilha),
    eventoId: trilha.evento.id,
    trilha: { tipo: trilha.tipo, etapa: "aprovar" },
  };
}

const exemplos = (linhas: LinhaDaFila[]) => linhas.slice(0, EXEMPLOS_NO_INICIO).map((linha) => ({ rotulo: linha.titulo, detalhe: linha.etiqueta, href: linha.href }));

export async function resumoParaInicio(agora: Date): Promise<ItemDoInicio[]> {
  const hoje = dataEmSaoPaulo(agora);
  const [quadro, proximos] = await Promise.all([
    carregarQuadroDasTrilhas(agora),
    criarConsultaDaEscala(await bancoParaLeitura()).eventosDaLista({ de: hoje, ate: somarDias(hoje, DIAS_PARA_MONTAR_ESCALA), statusEscala: ["SEM_ESCALA", "RASCUNHO"] }),
  ]);
  const masterclassesAMontar = proximos.filter((evento: EventoDaLista) => evento.status !== "CANCELADO" && evento.status !== "CONCLUIDO" && evento.tipoSigla === "MC");
  const porPrazo = (a: TrilhaDoQuadro, b: TrilhaDoQuadro) => a.pendencia!.prazo.localeCompare(b.pendencia!.prazo) || a.chave.localeCompare(b.chave);
  const aEnviar = quadro.trilhas.filter(faltaEnviar).sort(porPrazo).map(linhaDeEnvio);
  const aAprovar = quadro.trilhas.filter(faltaAprovar).sort(porPrazo).map(linhaDeAprovacao);

  return [
    {
      chave: "trilhas-a-enviar",
      titulo: "Trilhas a enviar",
      quantidade: aEnviar.length,
      href: "/dashboard/operacional",
      exemplos: exemplos(aEnviar),
      fila: aEnviar,
    },
    {
      chave: "trilhas-a-aprovar",
      titulo: "Trilhas aguardando aprovação",
      quantidade: aAprovar.length,
      href: "/escalas/aprovacao",
      exemplos: exemplos(aAprovar),
      fila: aAprovar,
    },
    {
      chave: "escalas-a-montar-masterclass",
      titulo: "Escalas a montar · Masterclass",
      quantidade: masterclassesAMontar.length,
      href: "/escalas?situacao=a-montar&tipo=MC&masterclass=mostrar",
      exemplos: masterclassesAMontar.slice(0, EXEMPLOS_NO_INICIO).map((evento) => ({
        rotulo: `${identificacao(evento)} · ${dataCurta(evento.dataInicio)}`,
        detalhe: `${evento.preenchidas} de ${evento.vagas} vagas`,
        href: escala(evento.id),
      })),
      // Masterclass não vira linha da fila (são dezenas): o Painel de controle mostra o total por semana.
      fila: [],
      datas: masterclassesAMontar.map((evento) => evento.dataInicio),
    },
    {
      // Não é pendência: trilhas que ainda não liberaram, para o time saber o que vem.
      chave: "trilhas-liberam-em-breve",
      titulo: "Liberam em breve",
      quantidade: 0,
      href: "/dashboard/operacional?ver=liberacao",
      exemplos: [],
      semCartao: true,
      agenda: liberamEmBreve(quadro.trilhas, LIBERAM_EM_BREVE).map((trilha) => {
        const dias = diasAte(hoje, trilha.marcos.liberacao);
        return {
          dia: trilha.marcos.liberacao,
          rotulo: identificacao(trilha.evento),
          detalhe: `${trilha.tipo === "COM_VOO" ? "Com voo" : "Sem voo"} · ${dias === 1 ? "amanhã" : `em ${dias} dias`}`,
          href: escala(trilha.evento.id),
        };
      }),
    },
  ];
}
