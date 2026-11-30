"use client";

import { ErroDaPagina } from "@/app/(time)/_componentes/ui";

export default function ErroNaDashboard({ reset }: { error: Error; reset: () => void }) {
  return <ErroDaPagina tela="a dashboard" aoTentarDeNovo={reset} />;
}
