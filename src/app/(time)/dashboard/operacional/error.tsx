"use client";

import { ErroDaPagina } from "@/app/(time)/_componentes/ui";

export default function ErroNaDashboardOperacional({ reset }: { error: Error; reset: () => void }) {
  return <ErroDaPagina tela="a dashboard do operacional" aoTentarDeNovo={reset} />;
}
