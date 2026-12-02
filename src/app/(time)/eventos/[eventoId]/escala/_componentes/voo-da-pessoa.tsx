"use client";

import { CalendarDays, CircleAlert, CircleCheck, Hourglass, Plane } from "lucide-react";
import { useId, useState } from "react";

import type { VooDeQuemVaiDeAviao } from "@/fluxos/logistica";

import { useAcao } from "@/app/(time)/_componentes/ui";
import { Botao } from "../../../../_componentes/ui/botao";
import { CaixaDeMarcar, CampoDeSelecao, CampoDeTexto, CampoDeTextoLongo } from "../../../../_componentes/ui/campo";
import { PainelLateral } from "../../../../_componentes/ui/dialogo";
import { dataCurta } from "../../../../_componentes/ui/formatos";
import { Chip } from "../../../../_componentes/ui/situacao";
import { removerVooPrevisto, salvarVooPrevisto } from "../acoes";

// O voo de quem vai de avião, na Montar escala (docs/08 §6.2, docs/07 §4.11): falta, previsto, na agência, com
// impedimento ou emitido. Quem monta preenche antes de enviar a trilha com voo; a agência só recebe depois que a líder
// aprova. Componente do navegador: de @/fluxos só entram tipos.

const PREFERENCIAS = [
  { valor: "QUALQUER", rotulo: "Qualquer horário" },
  { valor: "MANHA", rotulo: "Manhã" },
  { valor: "TARDE", rotulo: "Tarde" },
  { valor: "NOITE", rotulo: "Noite" },
];

export type SugestaoDoVoo = { origemCidade: string; destinoCidade: string; dataIda: string; dataVolta: string };

function PainelDoVoo({
  aberto,
  aoFechar,
  eventoId,
  pessoaId,
  nome,
  contexto,
  previsto,
  sugestao,
}: {
  aberto: boolean;
  aoFechar: () => void;
  eventoId: string;
  pessoaId: string;
  nome: string;
  /** "Líder · Confronto 62 · 08/03 a 11/03". */
  contexto: string;
  previsto: VooDeQuemVaiDeAviao["previsto"];
  sugestao: SugestaoDoVoo;
}) {
  const idDoFormulario = useId();
  const { despachar, pendente, erros } = useAcao(salvarVooPrevisto, { aoConcluir: aoFechar });
  const remocao = useAcao(removerVooPrevisto, { aoConcluir: aoFechar, toastDeCampo: true });
  const [soIda, setSoIda] = useState(previsto ? previsto.dataVolta === null : false);
  const inicial = previsto ?? { ...sugestao, preferenciaIda: null, preferenciaVolta: null, observacao: null };

  return (
    <PainelLateral
      aberto={aberto}
      aoFechar={aoFechar}
      titulo={`Voo de ${nome}`}
      subtitulo={contexto}
      rodape={
        <>
          {previsto && (
            <form action={remocao.despachar} className="mr-auto">
              <input type="hidden" name="eventoId" value={eventoId} />
              <input type="hidden" name="pessoaId" value={pessoaId} />
              <Botao type="submit" variante="texto" carregando={remocao.pendente} textoCarregando="Removendo…">
                Remover voo previsto
              </Botao>
            </form>
          )}
          <Botao onClick={aoFechar}>Cancelar</Botao>
          <Botao type="submit" form={idDoFormulario} variante="primario" carregando={pendente} textoCarregando="Salvando…">
            Salvar voo
          </Botao>
        </>
      }
    >
      <form id={idDoFormulario} action={despachar} aria-label={`Voo de ${nome}`} className="grid gap-4">
        <input type="hidden" name="eventoId" value={eventoId} />
        <input type="hidden" name="pessoaId" value={pessoaId} />
        {!previsto && (
          <p className="rounded-[10px] bg-[var(--ds-tint-soft)] px-3 py-2 text-[13px] text-[var(--ds-tint-text)]">
            Sugestão: ida na véspera e volta no último dia, saindo da cidade do cadastro. Confira e ajuste.
          </p>
        )}
        <CampoDeTexto nome="origemCidade" rotulo="Sai de" obrigatorio maxLength={80} defaultValue={inicial.origemCidade} placeholder="Manaus (AM)" erros={erros("origemCidade")} />
        <CampoDeTexto nome="destinoCidade" rotulo="Chega em" obrigatorio maxLength={80} defaultValue={inicial.destinoCidade} placeholder="Porto Alegre (RS)" erros={erros("destinoCidade")} />
        <div className="grid grid-cols-2 gap-4">
          <CampoDeTexto nome="dataIda" rotulo="Ida" type="date" obrigatorio defaultValue={inicial.dataIda} erros={erros("dataIda")} />
          <CampoDeSelecao nome="preferenciaIda" rotulo="Horário da ida" opcoes={PREFERENCIAS} valorInicial={inicial.preferenciaIda ?? "QUALQUER"} erros={erros("preferenciaIda")} />
        </div>
        {!soIda && (
          <div className="grid grid-cols-2 gap-4">
            <CampoDeTexto nome="dataVolta" rotulo="Volta" type="date" obrigatorio defaultValue={inicial.dataVolta ?? sugestao.dataVolta} erros={erros("dataVolta")} />
            <CampoDeSelecao nome="preferenciaVolta" rotulo="Horário da volta" opcoes={PREFERENCIAS} valorInicial={inicial.preferenciaVolta ?? "QUALQUER"} erros={erros("preferenciaVolta")} />
          </div>
        )}
        <CaixaDeMarcar rotulo="Só a ida (sem voo de volta)" checked={soIda} onChange={(evento) => setSoIda(evento.target.checked)} />
        <CampoDeTextoLongo nome="observacao" rotulo="Observação para a agência (opcional)" maxLength={500} defaultValue={inicial.observacao ?? ""} erros={erros("observacao")} />
        <p className="text-[12.5px] text-[var(--ds-label-2)]">A agência só recebe este voo depois que a líder aprovar a escala de avião. Até lá dá para corrigir à vontade.</p>
      </form>
    </PainelLateral>
  );
}

/** A célula "Voo" da linha da pessoa no bloco com voo. */
export function VooDaPessoa({
  eventoId,
  pessoaId,
  nome,
  contexto,
  voo,
  sugestao,
  editavel,
}: {
  eventoId: string;
  pessoaId: string;
  nome: string;
  contexto: string;
  /** Indefinido só enquanto a página não recarrega depois de a pessoa virar "Avião". */
  voo: VooDeQuemVaiDeAviao | undefined;
  sugestao: SugestaoDoVoo;
  /** A trilha com voo está em montagem (ou não aprovada) e a escrita está ligada. */
  editavel: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const painel = editavel && (
    <PainelDoVoo aberto={aberto} aoFechar={() => setAberto(false)} eventoId={eventoId} pessoaId={pessoaId} nome={nome} contexto={contexto} previsto={voo?.previsto ?? null} sugestao={sugestao} />
  );

  if (!voo || voo.situacao === "SEM_DADOS") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-[var(--ds-orange-deep)]">Falta o voo</span>
        {editavel && (
          <Botao variante="primario" tamanho="pequeno" icone={<Plane size={16} aria-hidden />} onClick={() => setAberto(true)} aria-label={`Preencher o voo de ${nome}`}>
            Preencher voo
          </Botao>
        )}
        {painel}
      </div>
    );
  }

  if (voo.situacao === "PREVISTO" && voo.previsto) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Chip tom="informacao" icone={<CalendarDays size={14} aria-hidden />}>
          Previsto · ida {dataCurta(voo.previsto.dataIda)}
          {voo.previsto.dataVolta ? ` · volta ${dataCurta(voo.previsto.dataVolta)}` : " · só ida"}
        </Chip>
        {editavel && (
          <button type="button" onClick={() => setAberto(true)} className="text-[13px] font-medium text-[var(--ds-tint-text)] hover:underline" aria-label={`Editar o voo de ${nome}`}>
            Editar
          </button>
        )}
        {painel}
      </div>
    );
  }

  // Com pedido: um chip por pedido que não foi cancelado, com o que a agência disse dele.
  return (
    <div className="grid gap-1">
      {voo.pedidos.map((pedido) => {
        if (pedido.situacao === "EMITIDO") {
          return (
            <span key={pedido.referencia}>
              <Chip tom="sucesso" icone={<CircleCheck size={14} aria-hidden />}>
                {pedido.referencia} · emitido
              </Chip>
            </span>
          );
        }
        if (pedido.andamento === "IMPEDIDO") {
          return (
            <span key={pedido.referencia} className="grid gap-0.5">
              <span>
                <Chip tom="perigo" icone={<CircleAlert size={14} aria-hidden />}>
                  {pedido.referencia} · com impedimento
                </Chip>
              </span>
              {pedido.andamentoMotivo && <span className="sem-caixa-alta text-[12.5px] text-[var(--ds-red-deep)]">“{pedido.andamentoMotivo}”</span>}
            </span>
          );
        }
        return (
          <span key={pedido.referencia}>
            <Chip tom="informacao" icone={<Hourglass size={14} aria-hidden />}>
              {pedido.referencia} · {pedido.andamento === "EM_ANDAMENTO" ? "em andamento na agência" : "aguardando a agência"}
            </Chip>
          </span>
        );
      })}
    </div>
  );
}
