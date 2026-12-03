"use client";

import { ErroDaPagina } from "@/app/(time)/_componentes/ui";

export default function ErroNaDashboardDoStaff({ reset }: { error: Error; reset: () => void }) {
  return <ErroDaPagina tela="a dashboard do staff" aoTentarDeNovo={reset} />;
}
