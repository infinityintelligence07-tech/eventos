import type { ReactNode } from "react";

import { logger } from "@/core/logging";
import { situacaoDaEscrita } from "@/fluxos/_base";
import { staffDaIdentidade } from "@/fluxos/pessoas";

import type { ContadoresDoMenu } from "./_componentes/menu";
import { Painel } from "./_componentes/painel";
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
  return (
    <Painel
      ambiente={{
        escritaLiberada: escrita.liberada,
        motivoDaEscrita: escrita.liberada ? undefined : escrita.motivo,
        usuario: { nome: ator.nome, email: ator.email, origem: ator.origem, perfis: [...ator.perfis], ehStaff },
        contadores,
      }}
    >
      {children}
    </Painel>
  );
}
