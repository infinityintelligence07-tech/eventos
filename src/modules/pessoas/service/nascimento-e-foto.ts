import { logger } from "@/core/logging";

import { apresentarNascimentoEFoto, type LinhaDeNascimentoEFoto, type NascimentoEFotoDaTela } from "../domain/nascimento-e-foto";

// Função ausente, erro ou 0 linhas: a tela segue e mostra "indisponível". O log leva o SQLSTATE e nunca a mensagem.

function codigoSql(erro: unknown): string | undefined {
  let atual: unknown = erro;
  for (let i = 0; atual && typeof atual === "object" && i < 6; i += 1) {
    const codigo = (atual as { code?: unknown }).code;
    if (typeof codigo === "string" && /^[0-9A-Z]{5}$/.test(codigo)) return codigo;
    atual = (atual as { cause?: unknown }).cause;
  }
  return undefined;
}

export async function nascimentoEFotoDoStaff(
  ler: () => Promise<LinhaDeNascimentoEFoto | null>,
  hosts: ReadonlySet<string>,
): Promise<NascimentoEFotoDaTela> {
  try {
    return apresentarNascimentoEFoto(await ler(), hosts);
  } catch (erro: unknown) {
    logger.warn({ componente: "meu-cadastro", codigo: "NASCIMENTO_FOTO_INDISPONIVEL", sqlstate: codigoSql(erro) }, "nascimento e foto indisponíveis");
    return { situacao: "INDISPONIVEL" };
  }
}
