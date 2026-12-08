import { globSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { PERMISSOES, type Permissao } from "@/core/autorizacao";

// Toda server action exportada passa por executarAcao (ou executarLeitura, nas prévias) com a permissão da docs/09 §4.3.
const ESPERADO: Record<string, Record<string, Permissao>> = {
  "eventos/[eventoId]/acoes.ts": { salvarDadosDoEvento: "evento.editar" },
  "eventos/[eventoId]/escala/acoes.ts": {
    confirmarVagas: "escala.montar",
    alterarVagas: "escala.montar",
    definirVagaDigitada: "escala.montar",
    adicionarVagaManual: "escala.montar",
    removerVagaManual: "escala.montar",
    porNaVaga: "escala.montar",
    tirarDaVaga: "escala.montar",
    atualizarConvocacao: "escala.montar",
    enviarParaAprovacao: "escala.montar",
    aprovarEscala: "escala.aprovar",
    devolverEscala: "escala.aprovar",
    reabrirEscala: "escala.reabrir",
    // Por trilha (docs/07 §4.10): as mesmas permissões da escala inteira. A fila de aprovação usa estas actions.
    enviarTrilha: "escala.montar",
    aprovarTrilha: "escala.aprovar",
    devolverTrilha: "escala.aprovar",
    reabrirTrilha: "escala.reabrir",
    // O voo de quem vai de avião, preenchido por quem monta antes de enviar a trilha com voo (docs/07 §4.11).
    salvarVooPrevisto: "escala.montar",
    removerVooPrevisto: "escala.montar",
  },
  "eventos/[eventoId]/comunicacao/acoes.ts": { marcarCopyComoEnviada: "comunicacao.enviar" },
  // O sino (docs/07 §4.13): todo o time abre e marca os próprios avisos; só a líder liga e desliga os tipos.
  "avisos/acoes.ts": { abrirAvisoAcao: "avisos.ler", marcarTodosComoLidosAcao: "avisos.ler" },
  "configuracoes/avisos/acoes.ts": { definirAvisoAcao: "config.avisos" },
  "disponibilidade/nova/acoes.ts": { abrirEnqueteAcao: "disponibilidade.gerir" },
  "disponibilidade/[enqueteId]/acoes.ts": {
    encerrarEnqueteAcao: "disponibilidade.gerir",
    reabrirEnqueteAcao: "disponibilidade.gerir",
    registrarRespostaAcao: "disponibilidade.registrar_resposta",
  },
  "pessoas/[pessoaId]/acoes.ts": {
    salvarPerfilAcao: "pessoas.editar",
    definirFuncoesAcao: "pessoas.editar",
    salvarVeiculoAcao: "pessoas.editar",
    salvarCoordenadasAcao: "pessoas.editar",
  },
  "logistica/acoes.ts": {
    registrarPedidoDeVooAcao: "logistica.gerir",
    dispensarLogisticaDoEventoAcao: "logistica.gerir",
    alterarPedidoAcao: "logistica.gerir",
    cancelarPedidoAcao: "logistica.gerir",
    manterPedidoAcao: "logistica.gerir",
    definirHotelDoVooAcao: "logistica.gerir",
    acrescentarHospedeAcao: "logistica.gerir",
    tirarHospedeAcao: "logistica.gerir",
    registrarRetornoDeVooAcao: "logistica.registrar_retorno_sdc",
    registrarRetornoDeHospedagemAcao: "logistica.registrar_retorno_sdc",
    aprovarPagamentoAcao: "logistica.aprovar_pagamento",
    desfazerAprovacaoAcao: "logistica.aprovar_pagamento",
    criarHospedagemAcao: "logistica.gerir",
    alterarHospedagemAcao: "logistica.gerir",
    removerHospedagemAcao: "logistica.gerir",
    registrarPedidoDeHospedagemAcao: "logistica.gerir",
    adicionarQuartoAcao: "logistica.gerir",
    removerQuartoAcao: "logistica.gerir",
    porNoQuartoAcao: "logistica.gerir",
    moverDeQuartoAcao: "logistica.gerir",
    tirarDoQuartoAcao: "logistica.gerir",
    definirPeriodoDoOcupanteAcao: "logistica.gerir",
    aplicarRoomingSugeridoAcao: "logistica.gerir",
    criarCaronaAcao: "logistica.gerir",
    removerCaronaAcao: "logistica.gerir",
    definirCaronaAcao: "logistica.gerir",
    tirarDaCaronaAcao: "logistica.gerir",
  },
  "custos/acoes.ts": {
    registrarSolicitacaoAcao: "custos.registrar",
    corrigirSolicitacaoAcao: "custos.registrar",
    calcularPreviaAcao: "custos.registrar",
    aprovarSolicitacaoAcao: "custos.auditar",
    reprovarSolicitacaoAcao: "custos.auditar",
    reabrirAuditoriaAcao: "custos.reabrir_auditoria",
  },
  "configuracoes/acesso/acoes.ts": { definirAcessoAcao: "config.acesso_do_time" },
  "configuracoes/acesso-da-sdc/acoes.ts": { incluirAcessoDaSdcAcao: "config.acesso_da_sdc", definirAcessoDaSdcAcao: "config.acesso_da_sdc" },
  "configuracoes/locais/acoes.ts": { salvarLocalAcao: "config.locais", ajustarLocalDoIamControlAcao: "config.locais", arquivarLocalAcao: "config.locais" },
  "configuracoes/modelos-de-copy/acoes.ts": {
    salvarModeloAcao: "config.modelos_copy",
    definirModeloAtivoAcao: "config.modelos_copy",
    previaDoModeloAcao: "config.modelos_copy",
    salvarLinkDeCustosAcao: "config.link_custos",
  },
  "configuracoes/voos/acoes.ts": { salvarAvisoDeVoosAcao: "config.aviso_de_voos" },
  "configuracoes/vagas/acoes.ts": {
    salvarRegraDeVagas: "config.regras_vagas",
    salvarFuncoesHabilitadas: "config.regras_vagas",
    recalcularVagasDoTipo: "config.regras_vagas",
  },
  "configuracoes/regras-de-custo/acoes.ts": { criarVigenciaDeRegraAcao: "config.regras_custo", desativarRegraAcao: "config.regras_custo" },
};

const RAIZ = path.resolve(import.meta.dirname, "..");

function permissoesDasActions(arquivo: string): Record<string, string | null> {
  const texto = readFileSync(path.join(RAIZ, arquivo), "utf8");
  const partes = texto.split(/^(?=export async function )/m).slice(1);
  return Object.fromEntries(
    partes.map((parte) => {
      const nome = /^export async function (\w+)/.exec(parte)![1]!;
      const permissao =
        /executarAcao\(\s*form,[\s\S]*?,\s*"([a-z_]+\.[a-z_]+)",\s*async/.exec(parte)?.[1] ?? /executarLeitura\(\s*"([a-z_]+\.[a-z_]+)"/.exec(parte)?.[1] ?? null;
      return [nome, permissao];
    }),
  );
}

describe("server actions com permissão (docs/09 §4.3)", () => {
  const arquivos = globSync("**/acoes.ts", { cwd: RAIZ }).filter((arquivo) => readFileSync(path.join(RAIZ, arquivo), "utf8").includes('"use server"'));

  it("os 16 arquivos de actions são os da tabela", () => {
    expect(arquivos.sort()).toEqual(Object.keys(ESPERADO).sort());
  });

  it.each(Object.keys(ESPERADO))("%s: toda action exportada exige a permissão da matriz", (arquivo) => {
    const encontradas = permissoesDasActions(arquivo);
    expect(encontradas).toEqual(ESPERADO[arquivo]);
    for (const permissao of Object.values(encontradas)) expect(PERMISSOES).toContain(permissao);
  });

  it("80 actions no total", () => {
    expect(Object.values(ESPERADO).flatMap(Object.keys)).toHaveLength(80);
  });
});
