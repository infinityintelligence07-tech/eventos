declare const marcaFotoPermitida: unique symbol;

/** URL https cujo host está na allowlist. Só este tipo entra em `<img src>`. */
export type FotoPermitida = string & { readonly [marcaFotoPermitida]: true };

export type LinhaDeNascimentoEFoto = { dataNascimento: string | null; foto: string | null };

export type NascimentoEFotoDaTela =
  | { situacao: "LIDO"; dataNascimento: string | null; foto: FotoPermitida | null }
  | { situacao: "INDISPONIVEL" };

/** Data completa em dia/mês/ano, a partir do `date` do Postgres (`AAAA-MM-DD`). Inválida vira nulo. */
export function dataCompleta(valor: string | null): string | null {
  if (!valor) return null;
  const casou = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor.trim());
  if (!casou) return null;
  const ano = Number(casou[1]);
  const mes = Number(casou[2]);
  const dia = Number(casou[3]);
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (data.getUTCFullYear() !== ano || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia) return null;
  return `${String(dia).padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ano}`;
}

/**
 * Foto exibível: https, sem usuário/senha na URL, host exatamente na allowlist.
 * Allowlist vazia rejeita qualquer URL (nenhuma foto vai para `<img src>`).
 */
export function fotoPermitida(valor: string | null, hosts: ReadonlySet<string>): FotoPermitida | null {
  if (!valor?.trim() || hosts.size === 0) return null;
  let url: URL;
  try {
    url = new URL(valor.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username !== "" || url.password !== "") return null;
  const aceitos = new Set([...hosts].map((host) => host.toLowerCase()));
  if (!aceitos.has(url.hostname.toLowerCase())) return null;
  return valor.trim() as FotoPermitida;
}

/** 0 linhas (nulo) é indisponível. Linha lida formata a data e filtra a foto. */
export function apresentarNascimentoEFoto(linha: LinhaDeNascimentoEFoto | null, hosts: ReadonlySet<string>): NascimentoEFotoDaTela {
  if (!linha) return { situacao: "INDISPONIVEL" };
  return { situacao: "LIDO", dataNascimento: dataCompleta(linha.dataNascimento), foto: fotoPermitida(linha.foto, hosts) };
}
