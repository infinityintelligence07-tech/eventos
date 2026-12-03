import { redirect } from "next/navigation";

import { exigirAtor } from "@/app/(time)/_servidor/usuario-atual";

// Sem isto o build (que roda sem sessão) grava a página como um redirecionamento fixo para o login.
export const dynamic = "force-dynamic";

/** A visão da agência abre em Voos, como a área da agência. */
export default async function PaginaDaVisaoDaAgencia() {
  await exigirAtor();
  redirect("/visao-da-agencia/voos");
}
