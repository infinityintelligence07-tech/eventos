"use client";

import { ErroDaPagina } from "@/app/(time)/_componentes/ui";

export default function ErroNosAvisos({ reset }: { error: Error; reset: () => void }) {
  return <ErroDaPagina tela="os avisos" aoTentarDeNovo={reset} />;
}
