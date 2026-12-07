"use client";

import { useEffect, useRef } from "react";

export const ROTULO_RECARREGAR = "Recarregar a página";

/** Igual a `MENSAGEM_DE_EVENTO_CANCELADO`. Fica aqui para o formulário (cliente) não puxar o módulo inteiro. */
export const MENSAGEM_QUE_RECARREGA =
  "Um evento desta enquete foi cancelado e saiu da lista. Recarregue a página para ver só os que ainda aceitam resposta.";

/** Só o evento que saiu da lista pede recarregar. Sessão e os outros erros ficam no aviso comum. */
export function ErroDoFormulario({ mensagem }: { mensagem: string }) {
  if (mensagem === MENSAGEM_QUE_RECARREGA) return <AlertaParaRecarregar mensagem={mensagem} />;
  return (
    <p className="login-error" role="alert">
      {mensagem}
    </p>
  );
}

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
