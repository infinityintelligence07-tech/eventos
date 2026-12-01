"use client";

import { useState } from "react";

import { useAcao } from "@/app/(time)/_componentes/ui";

import { Botao } from "../../_componentes/ui/botao";
import { CampoDeTextoLongo } from "../../_componentes/ui/campo";
import { Confirmacao } from "../../_componentes/ui/dialogo";
import { manterPedidoAcao } from "../acoes";

const LIMITE = 500;

/** "Manter como está": tira a marca "Revisar" do pedido, com a justificativa obrigatória (docs/08 §10.6). */
export function ManterPedido({ pedidoId, referencia }: { pedidoId: string; referencia: string }) {
  const [aberto, setAberto] = useState(false);
  const [justificativa, setJustificativa] = useState("");
  const { despachar, pendente, erros } = useAcao(manterPedidoAcao, {
    aoConcluir: () => {
      setAberto(false);
      setJustificativa("");
    },
  });
  return (
    <>
      <Botao tamanho="pequeno" onClick={() => setAberto(true)} aria-label={`Manter o pedido ${referencia} como está`}>
        Manter como está
      </Botao>
      <Confirmacao
        aberto={aberto}
        aoFechar={() => setAberto(false)}
        titulo={`Manter o pedido ${referencia} como está?`}
        descricao="A marca “Revisar” sai e o pedido segue como foi feito. Fica no histórico quem decidiu manter e por quê."
        rotuloConfirmar="Manter como está"
        carregando={pendente}
        acao={despachar}
      >
        <input type="hidden" name="pedidoId" value={pedidoId} />
        <CampoDeTextoLongo
          nome="justificativa"
          id={`justificativa-${pedidoId}`}
          rotulo="Por que fica como está"
          obrigatorio
          maxLength={LIMITE}
          value={justificativa}
          onChange={(evento) => setJustificativa(evento.target.value)}
          ajuda={`Obrigatório. ${justificativa.length} de ${LIMITE} caracteres`}
          erros={erros("justificativa")}
        />
      </Confirmacao>
    </>
  );
}
