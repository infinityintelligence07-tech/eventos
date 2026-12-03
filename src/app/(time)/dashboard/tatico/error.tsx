"use client";

import { ErroDaPagina } from "@/app/(time)/_componentes/ui";

export default function ErroNaDashboardTatica({ reset }: { error: Error; reset: () => void }) {
  return <ErroDaPagina tela="a dashboard do tático" aoTentarDeNovo={reset} />;
}
