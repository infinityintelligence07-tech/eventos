"use client";

import { useEffect, useRef } from "react";

export const ROTULO_RECARREGAR = "Recarregar a página";

/** Erro de evento cancelado: o foco vai para o botão que recarrega a lista que ainda vale. */
export function AlertaParaRecarregar({ mensagem }: { mensagem: string }) {
  const botao = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    botao.current?.focus();
  }, [mensagem]);

  return (
    <div className="login-error" role="alert">
      <p>{mensagem}</p>
      <button ref={botao} type="button" className="login-submit" autoFocus onClick={() => window.location.reload()}>
        {ROTULO_RECARREGAR}
      </button>
    </div>
  );
}
