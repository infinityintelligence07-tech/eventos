"use client";

import { ArrowRight, Info, Lock, Plane, PlaneTakeoff, RotateCcw, TriangleAlert, UserPlus } from "lucide-react";
import Link from "next/link";

import type { GrupoDaTrilha, TrilhaDoEvento } from "@/fluxos/escalas";
import type { PedidoParaRevisar, VooDeQuemVaiDeAviao } from "@/fluxos/logistica";

import { useAcao } from "@/app/(time)/_componentes/ui";
import { Botao } from "../../../../_componentes/ui/botao";
import { BotaoLink } from "../../../../_componentes/ui/botao-link";
import { dataCurta, dataEHora } from "../../../../_componentes/ui/formatos";
import { RotulosDasCelulas } from "../../../../_componentes/ui/rotulos-das-celulas";
import { Chip } from "../../../../_componentes/ui/situacao";
import { AprovarOuNaoAprovarTrilha, type EnvioDaTrilha, EnviarTrilha, type PedidoNaAgencia, ReabrirTrilha } from "../../../../escalas/_componentes/acoes-da-trilha";
import { ChipDoEstado, ChipDoPrazo, IconeDaTrilha, NOME_DA_TRILHA, textoDosDias } from "../../../../escalas/_componentes/trilha-visual";
import { dispensarLogisticaDoEventoAcao } from "../../../../logistica/acoes";
import { LinhaDaPessoa } from "./equipe-da-funcao";
import { type SugestaoDoVoo, VooDaPessoa } from "./voo-da-pessoa";

// Bloco da equipe de uma trilha (docs/08 §6.2): quem está nela, por função, com o estado, o prazo e a ação da trilha.
// Cada trilha tem o seu botão: não existe mais um "Enviar para aprovação" da escala inteira.

const BORDA_DO_ESTADO: Record<TrilhaDoEvento["estado"], string> = {
  NAO_SE_APLICA: "border-l-[var(--ds-separator)]",
  AGUARDANDO_LIBERACAO: "border-l-[var(--ds-separator)]",
  PENDENTE_DE_CRIACAO: "border-l-[var(--ds-orange-deep)]",
  EM_PREENCHIMENTO: "border-l-[var(--ds-orange-deep)]",
  AGUARDANDO_APROVACAO: "border-l-[var(--ds-tint)]",
  DEVOLVIDA: "border-l-[var(--ds-red-deep)]",
  APROVADA: "border-l-[var(--ds-green-deep)]",
};

const TH = "px-4 py-2.5 text-[12px] font-medium text-[var(--ds-label-2)]";

const sugestaoDoVoo = (cidadeDaPessoa: string | null, evento: { cidade: string | null; dataIda: string; dataVolta: string }): SugestaoDoVoo => ({
  origemCidade: cidadeDaPessoa ?? "",
  destinoCidade: evento.cidade ?? "",
  dataIda: evento.dataIda,
  dataVolta: evento.dataVolta,
});

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000);

function NaoPrecisaDeVoo({ eventoId }: { eventoId: string }) {
  const { despachar, pendente } = useAcao(dispensarLogisticaDoEventoAcao, { toastDeCampo: true });
  return (
    <form action={despachar}>
      <input type="hidden" name="eventoId" value={eventoId} />
      <input type="hidden" name="item" value="VOO" />
      <input type="hidden" name="dispensar" value="sim" />
      <Botao type="submit" tamanho="pequeno" carregando={pendente} textoCarregando="Marcando…">
        Este evento não precisa de voo
      </Botao>
    </form>
  );
}

export function EquipeDaTrilha({
  eventoId,
  codigo,
  caminho,
  trilha,
  grupos,
  escreve,
  podeAprovar,
  podeReabrir,
  envio,
  aberta,
  semVoo,
  hoje,
  voos = [],
  paraRevisar = [],
  eventoDoVoo,
  deAviao,
}: {
  eventoId: string;
  codigo: string;
  /** Endereço da Montar escala; o painel de sugestões abre com ?vaga= (e &aviao=sim no bloco com voo). */
  caminho: string;
  trilha: TrilhaDoEvento;
  grupos: GrupoDaTrilha[];
  /** A escrita está ligada e o evento não terminou. */
  escreve: boolean;
  podeAprovar: boolean;
  podeReabrir: boolean;
  /** As conferências do envio; nulo quando a trilha não está em montagem. */
  envio: EnvioDaTrilha | null;
  /** Trilha ainda não liberada e sem ninguém: só abre para montar quando quem monta pede ("Montar antes da liberação"). */
  aberta: boolean;
  /** O evento está marcado como "não precisa de voo". */
  semVoo: boolean;
  /** Dia de hoje em São Paulo (AAAA-MM-DD), vindo do servidor. */
  hoje: string;
  /** Só no bloco com voo: o voo de cada pessoa de avião (previsto, pedido ou emitido). */
  voos?: VooDeQuemVaiDeAviao[];
  /** Só no bloco com voo: de onde sai a sugestão do voo e o texto do painel ("Confronto 62 · 08/03 a 11/03"). */
  eventoDoVoo?: { rotulo: string; cidade: string | null; dataIda: string; dataVolta: string };
  /** Só no bloco com voo: pedidos de voo marcados "Revisar" porque a pessoa saiu da escala ou deixou de ir de avião. */
  paraRevisar?: PedidoParaRevisar[];
  /**
   * Só no bloco da Escala: quem vai de avião aparece junto, na função dela, com o selo "De avião" (decisão de
   * 03/12/2026: ninguém sai desta tela por ir de avião). O envio e a aprovação dessas pessoas continuam na Escala de
   * avião, e é a trava de lá que vale para elas.
   */
  deAviao?: { trilha: TrilhaDoEvento; grupos: GrupoDaTrilha[]; href: string };
}) {
  const { tipo, estado } = trilha;
  const comVoo = tipo === "COM_VOO";
  const nome = NOME_DA_TRILHA[tipo];
  const idDoTitulo = `equipe-${tipo}`;
  const editavel = escreve && trilha.editavel;
  // Dados de logística (deslocamento, montagem, hotel) só ficam travados com a trilha na mão da líder.
  const logisticaEditavel = escreve && trilha.status !== "AGUARDANDO_APROVACAO";
  const colunas = comVoo ? 8 : 7;
  const deAviaoNaFuncao = new Map((deAviao?.grupos ?? []).map((grupo) => [grupo.escalaId, grupo.pessoas] as const));
  const voam = (escalaId: string) => deAviaoNaFuncao.get(escalaId) ?? [];
  const quantosVoam = deAviao?.trilha.pessoas ?? 0;
  const comGente = grupos.filter((grupo) => grupo.pessoas.length + voam(grupo.escalaId).length > 0);
  // Com voo: só as funções que têm alguém de avião; as vagas abertas viram atalhos embaixo da tabela.
  const visiveis = editavel && !comVoo ? grupos : comGente;
  const comVaga = grupos.filter((grupo) => grupo.abertas > 0);
  const total = trilha.pessoas + quantosVoam;
  const pessoas = total === 1 ? "1 pessoa" : `${total} pessoas`;
  const aviaoEditavel = escreve && Boolean(deAviao?.trilha.editavel);
  const aviaoLogisticaEditavel = escreve && deAviao?.trilha.status !== "AGUARDANDO_APROVACAO";
  const adicionar = (escalaId: string) => `${caminho}${caminho.includes("?") ? "&" : "?"}vaga=${escalaId}${comVoo ? "&aviao=sim" : ""}`;

  // O que já foi para a agência: o diálogo de reabrir mostra antes, porque reabrir não cancela nenhum pedido.
  const nomeDe = new Map(grupos.flatMap((grupo) => grupo.pessoas.map((pessoa) => [pessoa.pessoaId, pessoa.nome] as const)));
  const pedidosNaAgencia: PedidoNaAgencia[] = comVoo
    ? voos.flatMap((voo) =>
        voo.pedidos.map((pedido) => ({
          referencia: pedido.referencia,
          quem: nomeDe.get(voo.pessoaId) ?? "pessoa da escala",
          ...(pedido.situacao === "EMITIDO"
            ? { situacao: "Comprado", tom: "sucesso" as const }
            : pedido.andamento === "IMPEDIDO"
              ? { situacao: "Com impedimento", tom: "perigo" as const }
              : pedido.andamento === "EM_ANDAMENTO"
                ? { situacao: "Em andamento", tom: "informacao" as const }
                : { situacao: "Aguardando a agência", tom: "neutro" as const }),
        })),
      )
    : [];

  const cabecalho = (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4 pb-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--ds-tint-soft)] text-[var(--ds-tint-text)]">
          <IconeDaTrilha tipo={tipo} />
        </span>
        <h3 id={idDoTitulo} className="text-[16px] font-bold">
          {nome} · {pessoas}
        </h3>
        {quantosVoam > 0 && (
          <Chip tom="informacao" icone={<Plane size={14} aria-hidden />}>
            {quantosVoam} de avião
          </Chip>
        )}
        <ChipDoEstado estado={estado} />
        {trilha.pendencia && <ChipDoPrazo rotulo={`${trilha.pendencia.etapa === "ENVIO" ? "Enviar" : "Aprovar"} até ${dataCurta(trilha.pendencia.prazo)}`} dias={trilha.pendencia.dias} situacao={trilha.pendencia.situacao} />}
        {trilha.status === "APROVADA" && (
          <Chip tom="neutro" icone={<Lock size={14} aria-hidden />}>
            Travada
          </Chip>
        )}
        {trilha.reabertura && (
          <Chip tom="neutro" icone={<RotateCcw size={14} aria-hidden />}>
            Alterada depois da aprovação
          </Chip>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {editavel && envio && !(estado === "AGUARDANDO_LIBERACAO" && trilha.pessoas === 0) && <EnviarTrilha eventoId={eventoId} tipo={tipo} envio={envio} />}
        {escreve && trilha.status === "AGUARDANDO_APROVACAO" &&
          (podeAprovar ? (
            <AprovarOuNaoAprovarTrilha eventoId={eventoId} tipo={tipo} codigo={codigo} prazoDeEnvio={trilha.marcos.envio} />
          ) : (
            <Link href="/escalas/aprovacao" className="text-[14px] font-medium text-[var(--ds-tint-text)] hover:underline">
              Ver na fila da líder
            </Link>
          ))}
        {escreve && trilha.status === "APROVADA" && podeReabrir && <ReabrirTrilha eventoId={eventoId} tipo={tipo} pedidos={pedidosNaAgencia} />}
      </div>
    </div>
  );

  // Não se aplica (evento sem voo ou do polo de casa) e ainda não liberada, sem ninguém: bloco recolhido, só com o aviso.
  const recolhida = trilha.pessoas === 0 && !aberta && (estado === "NAO_SE_APLICA" || estado === "AGUARDANDO_LIBERACAO");
  if (recolhida) {
    return (
      <section aria-labelledby={idDoTitulo} className="rounded-[var(--ds-radius-lg)] border border-dashed border-[var(--ds-separator)] bg-[var(--ds-surface-1)]">
        {cabecalho}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-4 text-[14px] text-[var(--ds-label-2)]">
          <p className="max-w-[720px]">
            {estado === "NAO_SE_APLICA"
              ? semVoo
                ? "Este evento está marcado como sem voo. Se alguém for de avião, adicione a pessoa aqui e a escala de avião passa a valer."
                : "Evento do polo de casa: a equipe é de lá. Se alguém for de avião, adicione a pessoa aqui e a escala de avião passa a valer."
              : `A montagem de ${comVoo ? "quem vai de avião" : "quem não vai de avião"} abre em ${dataCurta(trilha.marcos.liberacao)} (${textoDosDias(diasEntre(hoje, trilha.marcos.liberacao))}). Até lá não há prazo correndo.`}
          </p>
          {escreve && trilha.editavel && (
            <BotaoLink href={`${caminho}${caminho.includes("?") ? "&" : "?"}montar=${tipo}`} scroll={false} tamanho="pequeno">
              {estado === "NAO_SE_APLICA" ? "Adicionar quem vai de avião" : "Montar antes da liberação"}
            </BotaoLink>
          )}
        </div>
      </section>
    );
  }

  const tabela = (
    <div className="tabela-em-cartoes relative overflow-x-auto">
      <RotulosDasCelulas />
      <table className="w-full min-w-[820px] border-collapse text-[14px]">
        <caption className="sr-only">
          Equipe da {nome.toLowerCase()}: {pessoas}
        </caption>
        <thead className="bg-[var(--ds-surface-1)]">
          <tr>
            <th scope="col" className={`${TH} text-left`}>
              Pessoa
            </th>
            <th scope="col" className={`${TH} text-left`}>
              Sai de
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Distância
            </th>
            <th scope="col" className={`${TH} text-left`}>
              Deslocamento
            </th>
            <th scope="col" className={`${TH} text-center`}>
              Montagem
            </th>
            <th scope="col" className={`${TH} text-center`}>
              Hotel
            </th>
            {comVoo && (
              <th scope="col" className={`${TH} text-left`}>
                Voo
              </th>
            )}
            <th scope="col" className={`${TH} text-right`}>
              <span className="sr-only">Remover</span>
            </th>
          </tr>
        </thead>
        {visiveis.map((grupo) => (
          <tbody key={grupo.escalaId}>
            <tr className="border-t border-[var(--ds-separator)] bg-[var(--ds-surface-1)]">
              <th scope="colgroup" colSpan={colunas} className="px-4 py-2 text-left text-[12px] font-semibold text-[var(--ds-label-2)]">
                {grupo.titulo} · {grupo.pessoas.length + voam(grupo.escalaId).length === 1 ? "1 pessoa" : `${grupo.pessoas.length + voam(grupo.escalaId).length} pessoas`}
                {grupo.abertas > 0 ? ` · ${grupo.abertas === 1 ? "1 vaga aberta na função" : `${grupo.abertas} vagas abertas na função`}` : ""}
              </th>
            </tr>
            {grupo.pessoas.map((pessoa) => (
              <LinhaDaPessoa
                key={pessoa.id}
                eventoId={eventoId}
                pessoa={pessoa}
                editavel={editavel}
                deslocamentoEditavel={logisticaEditavel}
                voo={
                  comVoo && eventoDoVoo ? (
                    <VooDaPessoa
                      eventoId={eventoId}
                      pessoaId={pessoa.pessoaId}
                      nome={pessoa.nome}
                      contexto={`${grupo.titulo} · ${eventoDoVoo.rotulo}`}
                      voo={voos.find((item) => item.pessoaId === pessoa.pessoaId)}
                      sugestao={sugestaoDoVoo(pessoa.cidade, eventoDoVoo)}
                      editavel={editavel}
                    />
                  ) : undefined
                }
                perguntarSeVoa={!comVoo && editavel && pessoa.deslocamento === null}
              />
            ))}
            {voam(grupo.escalaId).map((pessoa) => (
              <LinhaDaPessoa
                key={pessoa.id}
                eventoId={eventoId}
                pessoa={pessoa}
                editavel={aviaoEditavel}
                deslocamentoEditavel={aviaoLogisticaEditavel}
                marca={
                  <Chip tom="informacao" icone={<Plane size={13} aria-hidden />}>
                    De avião
                  </Chip>
                }
              />
            ))}
            {editavel && !comVoo && grupo.abertas > 0 && (
              <tr className="border-t border-dashed border-[var(--ds-separator)]">
                <td colSpan={colunas - 1} className="px-4 py-3 text-[var(--ds-label-2)]">
                  {grupo.abertas === 1 ? "1 vaga aberta" : `${grupo.abertas} vagas abertas`}
                </td>
                <td className="px-4 py-3 text-right">
                  <BotaoLink href={adicionar(grupo.escalaId)} scroll={false} variante="primario" tamanho="pequeno" icone={<UserPlus size={16} aria-hidden />} className="whitespace-nowrap">
                    Adicionar pessoa
                  </BotaoLink>
                </td>
              </tr>
            )}
          </tbody>
        ))}
        {visiveis.length === 0 && (
          <tbody>
            <tr className="border-t border-[var(--ds-separator)]">
              <td colSpan={colunas} className="px-4 py-4 text-[var(--ds-label-2)]">
                {comVoo ? "Ninguém da escala está marcado como Avião." : "Ninguém nesta escala ainda."}
              </td>
            </tr>
          </tbody>
        )}
      </table>
    </div>
  );

  // Com voo: as vagas são da escala inteira; um atalho por função com vaga aberta abre o painel já "de avião".
  const atalhosDeAviao = comVoo && editavel && comVaga.length > 0 && (
    <div className="flex flex-wrap items-center gap-2 border-t border-dashed border-[var(--ds-separator)] px-5 py-3">
      <span className="mr-1 inline-flex items-center gap-1.5 text-[13px] text-[var(--ds-label-2)]">
        <PlaneTakeoff size={16} aria-hidden /> Adicionar quem vai de avião em:
      </span>
      {comVaga.map((grupo) => (
        <BotaoLink key={grupo.escalaId} href={adicionar(grupo.escalaId)} scroll={false} tamanho="pequeno" aria-label={`Adicionar quem vai de avião em ${grupo.titulo}`}>
          {grupo.titulo} <span className="font-normal text-[var(--ds-label-2)]">· {grupo.abertas === 1 ? "1 vaga" : `${grupo.abertas} vagas`}</span>
        </BotaoLink>
      ))}
    </div>
  );

  return (
    <section aria-labelledby={idDoTitulo} className={`rounded-[var(--ds-radius-lg)] border-l-4 bg-[var(--ds-surface)] shadow-[var(--ds-shadow-1)] ${BORDA_DO_ESTADO[estado]}`}>
      {cabecalho}
      {trilha.status === "DEVOLVIDA" && trilha.devolucao && (
        <p className="mx-5 mb-3 rounded-[var(--ds-radius-md)] bg-[var(--ds-red-soft)] px-4 py-3 text-[14px]">
          <span className="font-semibold">
            A líder não aprovou esta escala em {dataEHora(trilha.devolucao.em)}
            {trilha.devolucao.por ? ` (${trilha.devolucao.por})` : ""}.
          </span>{" "}
          <span className="sem-caixa-alta">“{trilha.devolucao.motivo ?? "Sem motivo informado."}”</span> O prazo de envio continua o mesmo: {dataCurta(trilha.marcos.envio)}.
        </p>
      )}
      {trilha.reabertura && (
        <p className="mx-5 mb-3 rounded-[var(--ds-radius-md)] bg-[var(--ds-orange-soft)] px-4 py-3 text-[14px]">
          <span className="font-semibold">
            Escala reaberta em {dataEHora(trilha.reabertura.em)}
            {trilha.reabertura.por ? ` (${trilha.reabertura.por})` : ""}.
          </span>{" "}
          {trilha.reabertura.motivo && <span className="sem-caixa-alta">“{trilha.reabertura.motivo}” </span>}O prazo de envio continua o mesmo: {dataCurta(trilha.marcos.envio)}. A líder aprova de novo depois das mudanças.
        </p>
      )}
      {trilha.status === "AGUARDANDO_APROVACAO" && (
        <p className="px-5 pb-3 text-[14px] text-[var(--ds-label-2)]">
          Esta escala está com a líder{trilha.enviadaEm ? ` desde ${dataEHora(trilha.enviadaEm)}` : ""}. Ela fica travada até a líder decidir; o resto do evento continua como está.
        </p>
      )}
      {comVoo && editavel && trilha.pessoas === 0 && estado !== "NAO_SE_APLICA" && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3 text-[14px] text-[var(--ds-label-2)]">
          <p>Adicione quem vai de avião nas funções abaixo. Se ninguém for, marque que o evento não precisa de voo e a escala de avião deixa de valer.</p>
          <NaoPrecisaDeVoo eventoId={eventoId} />
        </div>
      )}
      {deAviao && quantosVoam > 0 && (
        <p className="mx-5 mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[var(--ds-radius-md)] bg-[var(--ds-tint-soft)] px-4 py-3 text-[14px]">
          <span className="inline-flex items-start gap-2">
            <Plane size={16} aria-hidden className="mt-0.5 shrink-0 text-[var(--ds-tint-text)]" />
            <span>
              {quantosVoam === 1 ? "1 pessoa vai de avião e continua" : `${quantosVoam} pessoas vão de avião e continuam`} nesta lista, com o selo “De avião”. O voo de cada uma é preenchido na etapa Escala de
              avião, que a líder aprova à parte.
            </span>
          </span>
          <Link href={deAviao.href} className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-[var(--ds-tint-text)] hover:underline">
            Preencher voos <ArrowRight size={14} aria-hidden />
          </Link>
        </p>
      )}
      {trilha.status === "APROVADA" ? (
        <details className="group border-t border-[var(--ds-separator)]">
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-3 text-[14px]">
            <span className="text-[var(--ds-label-2)]">
              Aprovada{trilha.aprovadaEm ? ` em ${dataEHora(trilha.aprovadaEm)}` : ""}
              {trilha.aprovadaPor ? ` por ${trilha.aprovadaPor}` : ""}. {comGente.flatMap((grupo) => grupo.pessoas.map((pessoa) => pessoa.nome)).join(", ")}.
            </span>
            <span className="font-medium text-[var(--ds-tint-text)] group-open:hidden">Ver pessoas</span>
            <span className="hidden font-medium text-[var(--ds-tint-text)] group-open:inline">Recolher</span>
          </summary>
          {tabela}
          <p className="border-t border-[var(--ds-separator)] px-5 py-3 text-[13px] text-[var(--ds-label-2)]">
            Para tirar, incluir ou trocar alguém, a líder reabre só esta parte. Montagem e hotel continuam podendo mudar.
          </p>
        </details>
      ) : (
        <>
          {tabela}
          {atalhosDeAviao}
      {comVoo && paraRevisar.length > 0 && (
        <div className="border-t border-[var(--ds-separator)] px-5 py-3">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-[var(--ds-orange-deep)]">
            <TriangleAlert size={16} aria-hidden /> {paraRevisar.length === 1 ? "1 pedido de voo para revisar" : `${paraRevisar.length} pedidos de voo para revisar`}
          </p>
          <ul className="mt-2 grid gap-1.5 text-[14px]">
            {paraRevisar.map((pedido) => (
              <li key={pedido.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="sem-caixa-alta">
                  <span className="font-medium">{pedido.pessoaNome ?? "Pessoa"}</span> · {pedido.motivo === "SAIU_DA_ESCALA" ? "saiu da escala" : "deixou de ir de avião"} · {pedido.referencia}{" "}
                  {pedido.situacao === "EMITIDO" ? "já comprado" : "com a agência"}
                </span>
                <Link href={`/logistica/voos?evento=${eventoId}&ref=${pedido.referencia}`} className="text-[13px] font-semibold text-[var(--ds-tint-text)] hover:underline">
                  Abrir em Voos ›
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[12.5px] text-[var(--ds-label-2)]">Nada foi cancelado. Decida em cada um: alterar, cancelar ou manter.</p>
        </div>
      )}
          {comVoo && trilha.pessoas > 0 && (
            <p className="flex items-start gap-2 rounded-b-[var(--ds-radius-lg)] border-t border-[var(--ds-separator)] bg-[var(--ds-surface-1)] px-5 py-3 text-[13px] text-[var(--ds-label-2)]">
              <Info size={15} aria-hidden className="mt-0.5 shrink-0 text-[var(--ds-tint-text)]" />
              Ao aprovar, a líder manda para a agência o voo previsto de quem ainda não tem pedido. Quem já tem pedido continua com o mesmo pedido.
            </p>
          )}
        </>
      )}
    </section>
  );
}
