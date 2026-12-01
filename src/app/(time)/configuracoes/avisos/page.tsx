import type { Metadata } from "next";

import { Aviso, CARTAO, Chip, FaixaSemPermissao, FaixaSomenteLeitura, TITULO_DE_CARTAO } from "@/app/(time)/_componentes/ui";
import { CabecaDaTabela, CelulaDaTabela, ColunaDaTabela, LinhaDaTabela, Tabela } from "@/app/(time)/_componentes/ui/tabela";
import { exigirAtor, permissoesDoAtor } from "@/app/(time)/_servidor/usuario-atual";
import { situacaoDaEscrita } from "@/fluxos/_base";
import { carregarConfiguracaoDeAvisos } from "@/fluxos/avisos";
import { carregarPrazosDasTrilhas } from "@/fluxos/escalas";

import { InterruptorDoAviso } from "./_componentes/interruptor";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Avisos" };

/** Quais avisos o sistema manda e para quem (docs/08 §12.x). A líder liga e desliga; o time consulta. */
export default async function PaginaDeConfiguracaoDosAvisos() {
  await exigirAtor();
  const [configuracao, permissoes, escrita, prazos] = await Promise.all([carregarConfiguracaoDeAvisos(), permissoesDoAtor("config.avisos"), situacaoDaEscrita(), carregarPrazosDasTrilhas()]);
  const podeMudar = permissoes["config.avisos"];
  const motivo = !podeMudar ? "Só a líder pode ligar ou desligar os avisos." : escrita.liberada ? undefined : "Somente leitura neste ambiente.";
  const dias = prazos.diasDeAtencao;
  const antes = dias === 1 ? "1 dia antes" : `${dias} dias antes`;

  return (
    <>
      {!escrita.liberada && <FaixaSomenteLeitura />}
      {!podeMudar && <FaixaSemPermissao permissao="config.avisos" />}

      <Tabela legenda="Avisos do sistema" larguraMinima="min-w-[820px]">
        <CabecaDaTabela>
          <ColunaDaTabela>Aviso</ColunaDaTabela>
          <ColunaDaTabela>Quando sai</ColunaDaTabela>
          <ColunaDaTabela>Quem recebe</ColunaDaTabela>
          <ColunaDaTabela>Ligado</ColunaDaTabela>
        </CabecaDaTabela>
        <tbody>
          {configuracao.itens.map((item) => (
            <LinhaDaTabela key={item.tipo}>
              <CelulaDaTabela cabecalhoDaLinha className="sem-caixa-alta">
                {item.nome}
              </CelulaDaTabela>
              <CelulaDaTabela className="text-[13px] text-[var(--ds-label-2)]">{item.quando}</CelulaDaTabela>
              <CelulaDaTabela className="whitespace-nowrap">{item.quem}</CelulaDaTabela>
              <CelulaDaTabela>
                <InterruptorDoAviso tipo={item.tipo} nome={item.nome} ligado={item.ligado} motivoDesabilitado={motivo} />
              </CelulaDaTabela>
            </LinhaDaTabela>
          ))}
        </tbody>
      </Tabela>

      <section aria-labelledby="lembretes-de-prazo" className={`${CARTAO} mt-4 p-5`}>
        <h2 id="lembretes-de-prazo" className={TITULO_DE_CARTAO}>
          Lembretes de prazo
        </h2>
        <p className="mt-1 text-[13px] text-[var(--ds-label-2)]">Três avisos por prazo, e para. A pendência continua em vermelho no Painel de controle.</p>
        <ol className="mt-4 grid gap-3 sm:grid-cols-3">
          <li className="flex flex-wrap items-center gap-2 text-[14px]">
            <span className="font-medium">{antes}</span> <Chip tom="atencao">Entra em atenção</Chip>
          </li>
          <li className="flex flex-wrap items-center gap-2 text-[14px]">
            <span className="font-medium">No dia do prazo</span> <Chip tom="atencao">Vence hoje</Chip>
          </li>
          <li className="flex flex-wrap items-center gap-2 text-[14px]">
            <span className="font-medium">No dia seguinte</span> <Chip tom="perigo">Venceu</Chip>
          </li>
        </ol>
        <p className="mt-4 text-[12.5px] text-[var(--ds-label-2)]">“{antes}” é o mesmo limite de atenção dos prazos das trilhas. Os avisos de prazo saem às 6h, horário de São Paulo.</p>
      </section>

      <Aviso tom="neutro" className="mt-4">
        Cada aviso sai uma vez. Etapa concluída ou evento cancelado não gera lembrete. Quem fez a ação não recebe o aviso dela. Os avisos ficam só dentro do sistema: não vão por e-mail nem por WhatsApp.
      </Aviso>
    </>
  );
}
