import { bancoParaLeitura, type LinhaDaFila } from "@/fluxos/_base";
import { criarRepositorioPedidos, dataEmSaoPaulo, rotuloDaRevisao, somarDias, textoDosDiasQueFaltam } from "@/modules/logistica";

const reais = (centavos: number) => (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

import { type ItemDoInicio, LIMITE_DE_EXEMPLOS } from "./comum";
import { avisoDeVoosPorEvento } from "./voos";

/**
 * Contrato §7.3: eventos que entraram no prazo do aviso (Configurações › Aviso de voos, padrão 90 dias) e ainda não
 * têm nenhum pedido de voo, fora os que o time marcou como "não precisa de voo"; e pedidos alterados sem novo retorno
 * da SDC. O aviso é por evento porque o voo é pedido antes da escala: a quantidade do cartão é o número de eventos.
 */
export async function resumoParaInicio(agora: Date): Promise<ItemDoInicio[]> {
  const hoje = dataEmSaoPaulo(agora);
  const db = await bancoParaLeitura();
  const repo = criarRepositorioPedidos(db);
  const [aviso, esperandoAAgencia, aAprovar, paraRevisar] = await Promise.all([
    avisoDeVoosPorEvento(db, hoje),
    repo.pedidos({ desde: hoje, situacoes: ["PEDIDO", "ALTERADO"] }),
    repo.pedidos({ aAprovar: true }),
    repo.pedidos({ paraRevisar: true }),
  ]);
  const alterados = esperandoAAgencia.filter((pedido) => pedido.situacao === "ALTERADO");
  // A agência avisou que travou: o motivo fica à vista do time até ela resolver (docs/07 §4.11).
  const comImpedimento = esperandoAAgencia.filter((pedido) => pedido.andamento === "IMPEDIDO");

  const diaCurto = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
  const emQuantosDias = (dias: number) => (dias <= 0 ? "Evento hoje" : dias === 1 ? "Evento em 1 dia" : `Evento em ${dias} dias`);
  // Fila do Painel de controle: o voo vence no dia em que passa a contar como atrasado (D-60 no aviso padrão).
  const filaDeVoos = aviso.eventos.map((evento): LinhaDaFila => {
    const limite = somarDias(evento.dataInicio, -aviso.diasDoAtraso);
    const atrasado = evento.janela === "ATRASADO";
    return {
      chave: `voo-a-pedir-${evento.eventoId}`,
      titulo: `${evento.codigo ?? evento.nome} sem pedido de voo`,
      detalhe: `${emQuantosDias(evento.dias)} · ${atrasado ? `era para pedir até ${diaCurto(limite)}` : `pedir até ${diaCurto(limite)}`}`,
      href: `/logistica/voos?evento=${evento.eventoId}`,
      acao: "Pedir voo",
      vence: limite,
      ...(atrasado ? { urgencia: "critica" as const, etiqueta: "Atrasado" } : {}),
      eventoId: evento.eventoId,
    };
  });
  const referencias = (pedidos: { referencia: string }[]) => {
    const primeiras = pedidos.slice(0, 3).map((pedido) => pedido.referencia).join(", ");
    return pedidos.length > 3 ? `${primeiras} e mais ${pedidos.length - 3}` : primeiras;
  };
  const [primeiraCompra] = aAprovar;
  const filaDeCompras: LinhaDaFila[] =
    aAprovar.length === 0
      ? []
      : [
          {
            chave: "compras-a-aprovar",
            titulo: aAprovar.length === 1 ? `Compra da agência a aprovar · ${primeiraCompra!.referencia}` : `${aAprovar.length} compras da agência a aprovar`,
            detalhe:
              aAprovar.length === 1
                ? `${primeiraCompra!.pessoaNome ?? "Hospedagem"} · ${primeiraCompra!.evento.codigo ?? primeiraCompra!.evento.nome} · ${reais(primeiraCompra!.valorCentavos ?? 0)}`
                : `${reais(aAprovar.reduce((soma, pedido) => soma + (pedido.valorCentavos ?? 0), 0))} no total · ${referencias(aAprovar)}`,
            href: "/logistica/voos?situacao=EMITIDO",
            acao: "Conferir",
            vence: null,
            urgencia: "agora",
            etiqueta: "Aprovar",
            quantidade: aAprovar.length,
          },
        ];
  // Aqui quem age é a agência: sem prazo para o time, a linha fica no fim da fila.
  const filaDeAlterados: LinhaDaFila[] =
    alterados.length === 0
      ? []
      : [
          {
            chave: "pedidos-alterados",
            titulo: alterados.length === 1 ? "1 pedido alterado sem retorno da agência" : `${alterados.length} pedidos alterados sem retorno da agência`,
            detalhe: referencias(alterados),
            href: "/logistica/voos?situacao=ALTERADO",
            acao: "Ver pedidos",
            vence: null,
            etiqueta: "Com a agência",
            quantidade: alterados.length,
          },
        ];

  const enderecoDoPedido = (pedido: (typeof esperandoAAgencia)[number]) =>
    pedido.tipo === "VOO" ? `/logistica/voos?evento=${pedido.evento.id}&ref=${pedido.referencia}` : `/logistica/hospedagem?evento=${pedido.evento.id}`;
  const quemE = (pedido: (typeof esperandoAAgencia)[number]) => `${pedido.pessoaNome ?? "Hospedagem"} · ${pedido.evento.codigo ?? pedido.evento.nome}`;
  const filaDeImpedimentos = comImpedimento.map(
    (pedido): LinhaDaFila => ({
      chave: `pedido-com-impedimento-${pedido.referencia}`,
      titulo: `${pedido.referencia} · ${pedido.tipo === "VOO" ? "voo" : "hospedagem"} com impedimento na agência`,
      detalhe: `${quemE(pedido)}${pedido.andamentoMotivo ? ` · “${pedido.andamentoMotivo}”` : ""}`,
      href: enderecoDoPedido(pedido),
      acao: "Abrir pedido",
      vence: null,
      urgencia: "agora",
      etiqueta: "Resolver agora",
      eventoId: pedido.evento.id,
    }),
  );

  // "Revisar" (docs/07 §4.14): uma linha por evento, porque a decisão costuma ser tomada evento a evento.
  const revisarPorEvento = new Map<string, typeof paraRevisar>();
  for (const pedido of paraRevisar) revisarPorEvento.set(pedido.evento.id, [...(revisarPorEvento.get(pedido.evento.id) ?? []), pedido]);
  const filaDeRevisao = [...revisarPorEvento.values()].map((pedidos): LinhaDaFila => {
    const [primeiro] = pedidos;
    const evento = primeiro!.evento;
    const motivos = [...new Set(pedidos.map((pedido) => rotuloDaRevisao(pedido.revisarMotivo!)))];
    return {
      chave: `pedidos-para-revisar-${evento.id}`,
      titulo: pedidos.length === 1 ? `${primeiro!.referencia} para revisar · ${evento.codigo ?? evento.nome}` : `${pedidos.length} pedidos para revisar · ${evento.codigo ?? evento.nome}`,
      detalhe: `${motivos.join(" · ")}${pedidos.length > 1 ? ` · ${referencias(pedidos)}` : primeiro!.pessoaNome ? ` · ${primeiro!.pessoaNome}` : ""}`,
      href: `/eventos/${evento.id}`,
      acao: "Abrir evento",
      vence: null,
      urgencia: "agora",
      etiqueta: "Revisar",
      quantidade: pedidos.length,
      eventoId: evento.id,
    };
  });

  return [
    {
      chave: "pedidos-para-revisar",
      titulo: "Pedidos para revisar",
      explicacao: "Pedidos à agência que deixaram de valer como estão: a pessoa saiu da escala, deixou de ir de avião, a data do evento mudou ou o evento foi cancelado. Decida: alterar, cancelar ou manter.",
      fila: filaDeRevisao,
      quantidade: paraRevisar.length,
      href: "/logistica/voos",
      exemplos: paraRevisar.slice(0, LIMITE_DE_EXEMPLOS).map((pedido) => ({ rotulo: `${pedido.referencia} · ${pedido.pessoaNome ?? "Hospedagem"}`, detalhe: rotuloDaRevisao(pedido.revisarMotivo!), href: `/eventos/${pedido.evento.id}` })),
    },
    // Só o número do topo "Com a agência": pedidos de voo e de hospedagem que ela ainda não confirmou.
    { chave: "pedidos-com-a-agencia", titulo: "Com a agência", quantidade: esperandoAAgencia.length, href: "/dashboard/agencia", exemplos: [], semCartao: true },
    {
      chave: "pedidos-com-impedimento",
      titulo: "Pedidos com impedimento na agência",
      explicacao: "A agência avisou que não consegue comprar como foi pedido. Leia o motivo e altere o pedido, ou combine com ela.",
      fila: filaDeImpedimentos,
      quantidade: comImpedimento.length,
      href: "/logistica/voos?situacao=PEDIDO",
      exemplos: comImpedimento.slice(0, LIMITE_DE_EXEMPLOS).map((pedido) => ({ rotulo: `${pedido.referencia} · ${pedido.pessoaNome ?? "Hospedagem"}`, detalhe: pedido.andamentoMotivo ?? undefined, href: enderecoDoPedido(pedido) })),
    },
    {
      chave: "voos-a-pedir",
      titulo: "Eventos sem pedido de voo",
      explicacao: `Eventos em ${aviso.diasDoAviso} dias ou menos que ainda não têm nenhum pedido de voo à agência. Se o evento não precisa de voo, marque isso em Voos e ele sai daqui.`,
      fila: filaDeVoos,
      quantidade: aviso.eventos.length,
      href: "/logistica/voos",
      exemplos: aviso.eventos.slice(0, LIMITE_DE_EXEMPLOS).map((evento) => ({
        rotulo: evento.codigo ?? evento.nome,
        detalhe: evento.janela === "ATRASADO" ? `atrasado · ${textoDosDiasQueFaltam(evento.dias)}` : textoDosDiasQueFaltam(evento.dias),
        href: `/logistica/voos?evento=${evento.eventoId}`,
      })),
    },
    {
      // Time solicita → agência (SDC) compra e registra o valor → time confere e aprova o pagamento (voo e hospedagem).
      chave: "compras-a-aprovar",
      titulo: "Compras da agência a aprovar",
      fila: filaDeCompras,
      quantidade: aAprovar.length,
      href: "/logistica/voos?situacao=EMITIDO",
      exemplos: aAprovar.slice(0, LIMITE_DE_EXEMPLOS).map((pedido) => ({
        rotulo: `${pedido.referencia} · ${pedido.pessoaNome ?? "Hospedagem"}`,
        detalhe: `${pedido.evento.codigo ?? pedido.evento.nome} · ${reais(pedido.valorCentavos ?? 0)}`,
        href: pedido.tipo === "VOO" ? `/logistica/voos?evento=${pedido.evento.id}&ref=${pedido.referencia}` : `/logistica/hospedagem?evento=${pedido.evento.id}`,
      })),
    },
    {
      chave: "pedidos-alterados",
      titulo: "Pedidos alterados sem retorno da agência",
      fila: filaDeAlterados,
      quantidade: alterados.length,
      href: "/logistica/voos?situacao=ALTERADO",
      exemplos: alterados.slice(0, LIMITE_DE_EXEMPLOS).map((pedido) => ({
        rotulo: `${pedido.referencia} · ${pedido.pessoaNome ?? "Hospedagem"}`,
        detalhe: pedido.evento.codigo ?? pedido.evento.nome,
        href: pedido.tipo === "VOO" ? `/logistica/voos?ref=${pedido.referencia}` : `/logistica/hospedagem?evento=${pedido.evento.id}`,
      })),
    },
  ];
}
