"use client";

import { ErroDaPagina } from "@/app/(time)/_componentes/ui";

export default function ErroNaDashboardDaAgencia({ reset }: { error: Error; reset: () => void }) {
  return <ErroDaPagina tela="a dashboard da agência" aoTentarDeNovo={reset} />;
}
