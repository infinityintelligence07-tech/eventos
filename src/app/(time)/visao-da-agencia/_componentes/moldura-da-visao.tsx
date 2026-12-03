import type { ReactNode } from "react";

import { type AbaDaPagina, AbasDaPagina, Aviso, Migalha } from "@/app/(time)/_componentes/ui";

const ABAS: AbaDaPagina[] = [
  { href: "/visao-da-agencia/voos", rotulo: "Voos" },
  { href: "/visao-da-agencia/hospedagem", rotulo: "Hospedagem" },
];

/**
 * Em volta da tela da agência quando quem olha é o time: diz que é a visão dela, só leitura, e troca entre Voos e
 * Hospedagem (as duas abas que a agência tem). O título (h1) é o da própria tela da agência.
 */
export function MolduraDaVisaoDaAgencia({ tela, children }: { tela: "Voos" | "Hospedagem"; children: ReactNode }) {
  return (
    <>
      <Migalha itens={[{ rotulo: "Visão da agência", href: "/visao-da-agencia/voos" }, { rotulo: tela }]} />
      <Aviso tom="informacao" titulo="Você está vendo a tela da agência, do jeito que ela vê" className="mb-4">
        É só leitura: registrar a compra e avisar o andamento continuam com a agência. Um pedido feito pelo time aparece aqui na hora.
      </Aviso>
      <AbasDaPagina rotulo="Telas da agência" abas={ABAS} />
      {children}
    </>
  );
}
