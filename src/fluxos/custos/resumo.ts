import { bancoParaLeitura, type LinhaDaFila } from "@/fluxos/_base";
import { criarRepositorioSolicitacoes, ordenarParaAuditoria, rotuloDoNivel } from "@/modules/custos";

import { type ItemDoInicio, LIMITE_DE_EXEMPLOS } from "./comum";

const UM_DIA_MS = 86_400_000;

function espera(desde: Date, agora: Date): string {
  const dias = Math.floor((agora.getTime() - desde.getTime()) / UM_DIA_MS);
  return dias <= 0 ? "recebida hoje" : dias === 1 ? "há 1 dia" : `há ${dias} dias`;
}

/** Contrato §7.3: solicitações para auditar, com as críticas em destaque (primeiro e num item próprio). */
export async function resumoParaInicio(agora: Date): Promise<ItemDoInicio[]> {
  const fila = ordenarParaAuditoria(await criarRepositorioSolicitacoes(await bancoParaLeitura()).fila({ auditoria: "PENDENTE" }));
  const criticas = fila.filter((linha) => linha.nivel === "CRITICO");
  const exemplo = (linha: (typeof fila)[number]) => ({
    rotulo: `${linha.protocolo} · ${linha.pessoaNome}`,
    detalhe: [rotuloDoNivel(linha.nivel), espera(linha.criadoEm, agora)].filter(Boolean).join(" · "),
    href: `/custos?protocolo=${linha.protocolo}`,
  });
  // Fila do Painel de controle: uma linha só para a auditoria (as críticas contam dentro dela, em vermelho).
  const maisAntiga = fila.reduce<Date | null>((antiga, linha) => (antiga === null || linha.criadoEm < antiga ? linha.criadoEm : antiga), null);
  const [primeira] = fila;
  const noPainel: LinhaDaFila[] =
    fila.length === 0
      ? []
      : [
          {
            chave: "custos-para-auditar",
            titulo: fila.length === 1 ? `Custo para auditar · ${primeira!.protocolo}` : `${fila.length} solicitações de custo para auditar`,
            detalhe:
              fila.length === 1
                ? `${primeira!.pessoaNome} · ${espera(primeira!.criadoEm, agora)}`
                : [criticas.length > 0 ? `${criticas.length} com alerta crítico` : null, maisAntiga ? `a mais antiga ${espera(maisAntiga, agora)}` : null].filter(Boolean).join(" · "),
            href: fila.length === 1 ? `/custos?protocolo=${primeira!.protocolo}` : "/custos",
            acao: "Auditar",
            vence: null,
            urgencia: criticas.length > 0 ? "critica" : "agora",
            etiqueta: criticas.length > 0 ? "Crítico" : "Auditar",
            quantidade: fila.length,
          },
        ];
  return [
    { chave: "custos-para-auditar", titulo: "Custos para auditar", quantidade: fila.length, href: "/custos", exemplos: fila.slice(0, LIMITE_DE_EXEMPLOS).map(exemplo), fila: noPainel },
    { chave: "custos-criticos", titulo: "Custos com alerta crítico", quantidade: criticas.length, href: "/custos?alerta=CRITICO", exemplos: criticas.slice(0, LIMITE_DE_EXEMPLOS).map(exemplo), fila: [] },
  ];
}
