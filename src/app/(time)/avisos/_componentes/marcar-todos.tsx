"use client";

import type { ReactNode } from "react";

import { useAcao } from "../../_componentes/ui/acao";
import { Botao } from "../../_componentes/ui/botao";
import { marcarTodosComoLidosAcao } from "../acoes";

export function BotaoDeMarcarTodos({ icone }: { icone: ReactNode }) {
  const { despachar, pendente } = useAcao(marcarTodosComoLidosAcao);
  return (
    <form action={despachar}>
      <Botao type="submit" icone={icone} carregando={pendente} textoCarregando="Marcando…">
        Marcar todos como lidos
      </Botao>
    </form>
  );
}
