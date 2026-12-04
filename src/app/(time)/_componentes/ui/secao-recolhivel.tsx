"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";

import { CARTAO, TITULO_DE_CARTAO, TITULO_DE_SECAO } from "./classes";
import {
  alternarAberto,
  atributosDoGatilho,
  classeDoGatilho,
  COMECA_ABERTO,
  idDoPainel,
  idDoTitulo,
  painelEstaOculto,
} from "./secao-recolhivel-logica";

type Nivel = "h2" | "h3";
type Aparencia = "solta" | "cartao";

function classesDoTitulo(nivel: Nivel): string {
  switch (nivel) {
    case "h2":
      return TITULO_DE_SECAO;
    case "h3":
      return TITULO_DE_CARTAO;
    default: {
      const nunca: never = nivel;
      return nunca;
    }
  }
}

function classesDaSecao(aparencia: Aparencia, className: string): string {
  switch (aparencia) {
    case "solta":
      return className;
    case "cartao":
      return `${CARTAO} min-w-0 p-5 ${className}`.trim();
    default: {
      const nunca: never = aparencia;
      return nunca;
    }
  }
}

/**
 * Bloco que abre fechado e expande no título (disclosure, WAI-ARIA).
 * O título é um `<button>` dentro do heading: Enter e Espaço vêm do botão nativo.
 */
export function SecaoRecolhivel({
  id,
  titulo,
  nivel = "h3",
  aparencia = "solta",
  className = "",
  children,
}: {
  id: string;
  titulo: ReactNode;
  /** h2 na ficha da pessoa; h3 nos cartões, painéis e listas. */
  nivel?: Nivel;
  /** `cartao` repete o invólucro do `Cartao` quando o histórico era um cartão. */
  aparencia?: Aparencia;
  className?: string;
  children: ReactNode;
}) {
  const [aberto, setAberto] = useState(COMECA_ABERTO);
  const Titulo = nivel;
  const Icone = aberto ? ChevronDown : ChevronRight;

  return (
    <section id={id} aria-labelledby={idDoTitulo(id)} className={classesDaSecao(aparencia, className)}>
      <Titulo id={idDoTitulo(id)} className={classesDoTitulo(nivel)}>
        <button {...atributosDoGatilho(id, aberto)} onClick={() => setAberto((atual) => alternarAberto(atual))} className={classeDoGatilho(aparencia)}>
          {/* globals.css tira a caixa alta do button. O span com font-semibold volta a ser título, como os outros h2/h3. */}
          <span className="font-semibold">{titulo}</span>
          <Icone size={16} aria-hidden className="shrink-0 text-[var(--ds-label-2)]" />
        </button>
      </Titulo>
      <div id={idDoPainel(id)} hidden={painelEstaOculto(aberto)} className="mt-3">
        {children}
      </div>
    </section>
  );
}
