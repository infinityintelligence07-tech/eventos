import { logger } from "@/core/logging";

import { apresentarNascimentoEFoto, type LinhaDeNascimentoEFoto, type NascimentoEFotoDaTela } from "../domain/nascimento-e-foto";

// Função ausente, erro ou 0 linhas: a tela segue e mostra "indisponível". O log não leva o setting, a data nem a foto.

export async function nascimentoEFotoDoStaff(
  ler: () => Promise<LinhaDeNascimentoEFoto | null>,
  hosts: ReadonlySet<string>,
): Promise<NascimentoEFotoDaTela> {
  try {
    return apresentarNascimentoEFoto(await ler(), hosts);
  } catch {
    logger.warn({ componente: "meu-cadastro", codigo: "NASCIMENTO_FOTO_INDISPONIVEL" }, "nascimento e foto indisponíveis");
    return { situacao: "INDISPONIVEL" };
  }
}
