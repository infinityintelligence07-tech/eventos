import type { ReactNode } from "react";

import { modoDeTeste } from "@/core/ambiente";
import { veAVisaoDaAgencia } from "@/core/autorizacao/visao-da-agencia";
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
  const agora = new Date();
  // O que o menu precisa para aparecer, numa onda só, em vez de uma ida ao banco depois da outra.
  const [escrita, ehStaff, sino] = await Promise.all([
    situacaoDaEscrita(),
    identidadeDaSessao().then(async (sessao) => sessao !== null && (await staffDaIdentidade(sessao.identidade)) !== null),
    // O sino é opcional: se a leitura falhar, o menu aparece sem ele.
    carregarSinoDeAvisos(ator)
      .then((carregado) => ({ naoLidos: carregado.naoLidos, avisos: avisosParaATela(carregado.avisos, agora) }))
      .catch((erro: unknown) => {
        logger.error({ err: erro }, "falha ao carregar os avisos do sino");
        return null;
      }),
  ]);
  // Os contadores são a parte cara do layout (a fila inteira do Painel de controle, ~20 consultas): não seguram a
  // tela. A conta só começa aqui, depois do que o menu precisa (senão as consultas dela entram na frente no pool), o
  // HTML sai sem esperar e o menu ganha os números quando ela termina (painel.tsx). São um lembrete: se a conta
  // falhar, o menu aparece sem eles e a tela abre normalmente.
  const contadores = contadoresDoMenu().catch((erro: unknown): ContadoresDoMenu => {
    logger.error({ err: erro }, "falha ao contar as pendências do menu");
    return {};
  });
  return (
    <Painel
      ambiente={{
        escritaLiberada: escrita.liberada,
        teste: modoDeTeste(),
        motivoDaEscrita: escrita.liberada ? undefined : escrita.motivo,
        usuario: { nome: ator.nome, email: ator.email, origem: ator.origem, perfis: [...ator.perfis], ehStaff, veAAgencia: veAVisaoDaAgencia(ator) },
        contadores,
        sino,
      }}
    >
      {children}
    </Painel>
  );
}
