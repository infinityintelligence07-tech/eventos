"use client";

import { BadgeCheck, Plane, RotateCcw, Send, Undo2 } from "lucide-react";
import { useState } from "react";

import type { TipoDaTrilha } from "@/modules/escala";

import { useAcao } from "@/app/(time)/_componentes/ui";
import { Botao } from "../../_componentes/ui/botao";
import { CampoDeTextoLongo } from "../../_componentes/ui/campo";
import { Confirmacao } from "../../_componentes/ui/dialogo";
import { dataCurta } from "../../_componentes/ui/formatos";
import { Chip, type TomDoChip } from "../../_componentes/ui/situacao";
import { aprovarTrilha, devolverTrilha, enviarTrilha, reabrirTrilha } from "../../eventos/[eventoId]/escala/acoes";

// Ações de uma trilha da escala (docs/08 §6.2 e §6.3): enviar (quem monta), aprovar ou não aprovar (a líder) e reabrir.
// Componente do navegador: de @/modules/escala só entram tipos.

const NOME: Record<TipoDaTrilha, string> = { COM_VOO: "com voo", SEM_VOO: "sem voo" };
const LIMITE_DO_MOTIVO = 500;

function Campos({ eventoId, tipo }: { eventoId: string; tipo: TipoDaTrilha }) {
  return (
    <>
      <input type="hidden" name="eventoId" value={eventoId} />
      <input type="hidden" name="tipo" value={tipo} />
    </>
  );
}

export type EnvioDaTrilha = {
  statusEsperado: "EM_MONTAGEM" | "DEVOLVIDA";
  /** Por que ainda não dá para enviar (vagas sem número confirmado, ninguém de avião…). Vazio = pode. */
  motivos: string[];
  /** Vagas da escala ainda sem pessoa: o envio é permitido, com confirmação. */
  vagasAbertas: number;
  /** Só na sem voo: gente sem deslocamento informado, que vai junto nesta trilha. */
  semClassificacao: number;
};

export function EnviarTrilha({ eventoId, tipo, envio, tamanho = "normal" }: { eventoId: string; tipo: TipoDaTrilha; envio: EnvioDaTrilha; tamanho?: "normal" | "pequeno" }) {
  const [confirmando, setConfirmando] = useState(false);
  const { despachar, pendente } = useAcao(enviarTrilha, { aoConcluir: () => setConfirmando(false), toastDeCampo: true });
  const rotulo = envio.statusEsperado === "DEVOLVIDA" ? "Reenviar para aprovação" : "Enviar para aprovação";
  const icone = <Send size={tamanho === "pequeno" ? 16 : 18} aria-hidden />;
  const campos = (
    <>
      <Campos eventoId={eventoId} tipo={tipo} />
      <input type="hidden" name="statusEsperado" value={envio.statusEsperado} />
    </>
  );

  if (envio.motivos.length > 0) {
    return (
      <Botao variante="primario" tamanho={tamanho} icone={icone} motivoDesabilitado={envio.motivos.join(" ")}>
        {rotulo}
      </Botao>
    );
  }
  const avisos = [
    envio.vagasAbertas > 0 ? (envio.vagasAbertas === 1 ? "A escala tem 1 vaga aberta: a líder vai ver qual função está incompleta." : `A escala tem ${envio.vagasAbertas} vagas abertas: a líder vai ver quais funções estão incompletas.`) : null,
    envio.semClassificacao > 0
      ? envio.semClassificacao === 1
        ? "1 pessoa está sem deslocamento definido e vai junto nesta trilha, como quem não vai de avião."
        : `${envio.semClassificacao} pessoas estão sem deslocamento definido e vão juntas nesta trilha, como quem não vai de avião.`
      : null,
  ].filter((aviso): aviso is string => aviso !== null);

  if (avisos.length > 0) {
    return (
      <>
        <Botao variante="primario" tamanho={tamanho} icone={icone} onClick={() => setConfirmando(true)} aria-label={`${rotulo}: trilha ${NOME[tipo]}`}>
          {rotulo}
        </Botao>
        <Confirmacao
          aberto={confirmando}
          aoFechar={() => setConfirmando(false)}
          titulo={`Enviar a trilha ${NOME[tipo]} assim?`}
          descricao={avisos.join(" ")}
          rotuloConfirmar="Enviar mesmo assim"
          rotuloCancelar="Continuar montando"
          carregando={pendente}
          acao={despachar}
        >
          {campos}
        </Confirmacao>
      </>
    );
  }
  return (
    <form action={despachar}>
      {campos}
      <Botao type="submit" variante="primario" tamanho={tamanho} icone={icone} carregando={pendente} textoCarregando="Enviando…" aria-label={`${rotulo}: trilha ${NOME[tipo]}`}>
        {rotulo}
      </Botao>
    </form>
  );
}

/**
 * Aprovar (sem modal: dá para reabrir) e Não aprovar, que pede o motivo: quem montou precisa saber o que corrigir.
 * `prazoDeEnvio` (AAAA-MM-DD) aparece no diálogo para lembrar que não aprovar não reinicia a contagem.
 */
export function AprovarOuNaoAprovarTrilha({
  eventoId,
  tipo,
  codigo,
  prazoDeEnvio,
  tamanho = "normal",
}: {
  eventoId: string;
  tipo: TipoDaTrilha;
  codigo: string;
  prazoDeEnvio: string;
  tamanho?: "normal" | "pequeno";
}) {
  const [naoAprovando, setNaoAprovando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const aprovacao = useAcao(aprovarTrilha, { toastDeCampo: true });
  const devolucao = useAcao(devolverTrilha, {
    aoConcluir: () => {
      setNaoAprovando(false);
      setMotivo("");
    },
    toastDeCampo: true,
  });
  const tamanhoDoIcone = tamanho === "pequeno" ? 16 : 18;

  return (
    <div className="flex flex-wrap gap-2">
      <Botao variante="perigo" tamanho={tamanho} icone={<Undo2 size={tamanhoDoIcone} aria-hidden />} onClick={() => setNaoAprovando(true)} aria-label={`Não aprovar a trilha ${NOME[tipo]} de ${codigo}`}>
        Não aprovar
      </Botao>
      <form action={aprovacao.despachar}>
        <Campos eventoId={eventoId} tipo={tipo} />
        <Botao
          type="submit"
          variante="primario"
          tamanho={tamanho}
          icone={<BadgeCheck size={tamanhoDoIcone} aria-hidden />}
          carregando={aprovacao.pendente}
          textoCarregando="Aprovando…"
          aria-label={`Aprovar a trilha ${NOME[tipo]} de ${codigo}`}
        >
          Aprovar trilha
        </Botao>
      </form>
      <Confirmacao
        aberto={naoAprovando}
        aoFechar={() => setNaoAprovando(false)}
        titulo={`Não aprovar a trilha ${NOME[tipo]}?`}
        descricao={`${codigo}. Quem montou recebe o motivo e pode reenviar. O prazo de envio continua o mesmo (${dataCurta(prazoDeEnvio)}): não aprovar não reinicia a contagem.`}
        rotuloConfirmar="Não aprovar"
        destrutiva
        carregando={devolucao.pendente}
        acao={devolucao.despachar}
      >
        <Campos eventoId={eventoId} tipo={tipo} />
        <CampoDeTextoLongo
          nome="motivo"
          id={`motivo-${eventoId}-${tipo}`}
          rotulo="Motivo"
          obrigatorio
          maxLength={LIMITE_DO_MOTIVO}
          value={motivo}
          onChange={(evento) => setMotivo(evento.target.value)}
          ajuda={`Obrigatório. ${motivo.length} de ${LIMITE_DO_MOTIVO} caracteres`}
          erros={devolucao.erros("motivo")}
        />
      </Confirmacao>
    </div>
  );
}

/** Pedido que já está com a agência, para o diálogo de reabrir avisar antes (docs/08 §6.2). */
export type PedidoNaAgencia = { referencia: string; quem: string; situacao: string; tom: TomDoChip };

export function ReabrirTrilha({
  eventoId,
  tipo,
  tamanho = "normal",
  pedidos = [],
}: {
  eventoId: string;
  tipo: TipoDaTrilha;
  tamanho?: "normal" | "pequeno";
  /** Só na trilha com voo: os voos que já foram para a agência. Reabrir não cancela nenhum. */
  pedidos?: PedidoNaAgencia[];
}) {
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState("");
  const { despachar, pendente, erros } = useAcao(reabrirTrilha, {
    aoConcluir: () => {
      setAberto(false);
      setMotivo("");
    },
  });
  return (
    <>
      <Botao tamanho={tamanho} icone={<RotateCcw size={tamanho === "pequeno" ? 16 : 18} aria-hidden />} onClick={() => setAberto(true)}>
        Reabrir trilha
      </Botao>
      <Confirmacao
        aberto={aberto}
        aoFechar={() => setAberto(false)}
        titulo={`Reabrir a trilha ${NOME[tipo]}?`}
        descricao="Só esta trilha volta para a montagem e a aprovação dela é desfeita; a outra trilha fica como está. O prazo de envio não recomeça. Depois das mudanças, envie para aprovação de novo. Quem já recebeu a copy continua na escala."
        rotuloConfirmar="Reabrir trilha"
        carregando={pendente}
        acao={despachar}
      >
        <Campos eventoId={eventoId} tipo={tipo} />
        <CampoDeTextoLongo
          nome="motivo"
          id={`motivo-de-reabrir-${eventoId}-${tipo}`}
          rotulo="Motivo"
          obrigatorio
          maxLength={1000}
          value={motivo}
          onChange={(evento) => setMotivo(evento.target.value)}
          ajuda="Obrigatório. Fica no histórico e vai no aviso para o time."
          erros={erros("motivo")}
        />
        {pedidos.length > 0 && (
          <div className="mt-3 rounded-[var(--ds-radius-md)] bg-[var(--ds-orange-soft)] px-4 py-3 text-[13.5px]">
            <p className="flex items-center gap-2 text-[12.5px] font-bold text-[var(--ds-orange-deep)]">
              <Plane size={15} aria-hidden /> Já está com a agência
            </p>
            <ul className="mt-2 grid gap-1.5">
              {pedidos.map((pedido) => (
                <li key={pedido.referencia} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="sem-caixa-alta">
                    {pedido.referencia} · {pedido.quem}
                  </span>
                  <Chip tom={pedido.tom}>{pedido.situacao}</Chip>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12.5px]">Reabrir não cancela nenhum pedido. Se alguém sair da escala, o pedido dela ganha a marca “Revisar”, e o time decide o que fazer com ele.</p>
          </div>
        )}
      </Confirmacao>
    </>
  );
}
