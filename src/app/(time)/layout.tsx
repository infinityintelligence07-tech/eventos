import type { ReactNode } from "react";

import { logger } from "@/core/logging";
import { situacaoDaEscrita } from "@/fluxos/_base";
import { carregarSinoDeAvisos } from "@/fluxos/avisos";
import { staffDaIdentidade } from "@/fluxos/pessoas";

import type { ContadoresDoMenu } from "./_componentes/menu";
import { Painel } from "./_componentes/painel";
import { avisosParaATela } from "./_servidor/avisos";
import { contadoresDoMenu } from "./_servidor/pendencias";
import { exigirAtor, identidadeDaSessao } from "./_servidor/usuario-atual";

export default async function LayoutDoTime({ children }: { children: ReactNode }) {
  // Camada 1 da autorização (docs/09 §4.1): sem ator com perfil do Eventos, nada do Eventos é lido.
  const ator = await exigirAtor();
  const escrita = await situacaoDaEscrita();
  const sessao = await identidadeDaSessao();
  const ehStaff = sessao !== null && (await staffDaIdentidade(sessao.identidade)) !== null;
  // Os contadores são um lembrete: se a conta falhar, o menu aparece sem eles e a tela abre normalmente.
  const contadores = await contadoresDoMenu().catch((erro: unknown): ContadoresDoMenu => {
    logger.error({ err: erro }, "falha ao contar as pendências do menu");
    return {};
  });
  // O sino também: se a leitura falhar, o menu aparece sem ele.
  const agora = new Date();
  const sino = await carregarSinoDeAvisos(ator)
    .then((carregado) => ({ naoLidos: carregado.naoLidos, avisos: avisosParaATela(carregado.avisos, agora) }))
    .catch((erro: unknown) => {
      logger.error({ err: erro }, "falha ao carregar os avisos do sino");
      return null;
    });
  return (
    <Painel
      ambiente={{
        escritaLiberada: escrita.liberada,
        motivoDaEscrita: escrita.liberada ? undefined : escrita.motivo,
        usuario: { nome: ator.nome, email: ator.email, origem: ator.origem, perfis: [...ator.perfis], ehStaff },
        contadores,
        sino,
      }}
    >
      {children}
    </Painel>
  );
}
