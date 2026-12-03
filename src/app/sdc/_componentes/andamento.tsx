"use client";

import { CircleAlert, Hourglass } from "lucide-react";
import { useState } from "react";

import { type AcaoDoFormulario, useAcao } from "@/app/(time)/_componentes/ui";
import { Botao } from "@/app/(time)/_componentes/ui/botao";
import { CampoDeTextoLongo } from "@/app/(time)/_componentes/ui/campo";
import { Confirmacao } from "@/app/(time)/_componentes/ui/dialogo";
import { Chip } from "@/app/(time)/_componentes/ui/situacao";

// Andamento do pedido na agência (docs/07 §4.11): enquanto o pedido espera a compra, ela diz se está cuidando dele ou
// se travou, com o motivo. O time de eventos vê o que ela informar até ela mudar ou registrar a compra.

const LIMITE_DO_MOTIVO = 500;

type Andamento = "EM_ANDAMENTO" | "IMPEDIDO" | null;

/** O que a agência já disse sobre o pedido: o selo e, no impedimento, o motivo. */
export function AndamentoInformado({ andamento, motivo }: { andamento: Andamento; motivo: string | null }) {
  if (andamento === null) return null;
  if (andamento === "EM_ANDAMENTO") {
    return (
      <Chip tom="informacao" icone={<Hourglass size={14} aria-hidden />}>
        Você está cuidando
      </Chip>
    );
  }
  return (
    <span className="grid gap-1">
      <span>
        <Chip tom="perigo" icone={<CircleAlert size={14} aria-hidden />}>
          Com impedimento
        </Chip>
      </span>
      {motivo && <span className="sem-caixa-alta rounded-[8px] bg-[var(--ds-red-soft)] px-3 py-1.5 text-[13px] text-[var(--ds-red-deep)]">“{motivo}”</span>}
    </span>
  );
}

/** Os botões: "Estou cuidando", "Tenho um impedimento" (pede o motivo) e, com impedimento, "Resolvi o impedimento". */
export function BotoesDoAndamento({ acao, referencia, quem, andamento }: { acao: AcaoDoFormulario; referencia: string; /** Passageiro ou evento, para o diálogo. */ quem: string; andamento: Andamento }) {
  const [informando, setInformando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const simples = useAcao(acao, { toastDeCampo: true });
  const impedimento = useAcao(acao, {
    aoConcluir: () => {
      setInformando(false);
      setMotivo("");
    },
  });

  return (
    <>
      {andamento === null && (
        <form action={simples.despachar}>
          <input type="hidden" name="referencia" value={referencia} />
          <input type="hidden" name="andamento" value="EM_ANDAMENTO" />
          <Botao type="submit" tamanho="pequeno" icone={<Hourglass size={16} aria-hidden />} carregando={simples.pendente} aria-label={`Estou cuidando do pedido ${referencia}`}>
            Estou cuidando
          </Botao>
        </form>
      )}
      {andamento === "IMPEDIDO" ? (
        <form action={simples.despachar}>
          <input type="hidden" name="referencia" value={referencia} />
          <input type="hidden" name="andamento" value="NENHUM" />
          <Botao type="submit" tamanho="pequeno" carregando={simples.pendente} aria-label={`Resolvi o impedimento do pedido ${referencia}`}>
            Resolvi o impedimento
          </Botao>
        </form>
      ) : (
        <Botao variante="perigo" tamanho="pequeno" onClick={() => setInformando(true)} aria-label={`Tenho um impedimento no pedido ${referencia}`}>
          Tenho um impedimento
        </Botao>
      )}
      <Confirmacao
        aberto={informando}
        aoFechar={() => setInformando(false)}
        titulo="Qual é o impedimento?"
        descricao={`${referencia} · ${quem}. O time de eventos vê o motivo até você resolver ou registrar a compra.`}
        rotuloConfirmar="Avisar o time"
        carregando={impedimento.pendente}
        acao={impedimento.despachar}
      >
        <input type="hidden" name="referencia" value={referencia} />
        <input type="hidden" name="andamento" value="IMPEDIDO" />
        <CampoDeTextoLongo
          nome="motivo"
          id={`motivo-${referencia}`}
          rotulo="Motivo"
          obrigatorio
          maxLength={LIMITE_DO_MOTIVO}
          value={motivo}
          onChange={(evento) => setMotivo(evento.target.value)}
          placeholder="Ex.: sem voo direto nesse dia."
          ajuda={`Obrigatório. ${motivo.length} de ${LIMITE_DO_MOTIVO} caracteres`}
          erros={impedimento.erros("motivo")}
        />
      </Confirmacao>
    </>
  );
}
