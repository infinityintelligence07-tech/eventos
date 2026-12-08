/** Comentário do papel app_eventos que marca o cluster de produção (docs/10). */
export const COMENTARIO_DE_PRODUCAO = "eventos.ambiente=producao";

export const PAPEL_DO_SEED = "app_eventos_seed";
export const PAPEL_MARCADOR = "app_eventos";

export const HOSTS_DE_LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export const MARCADORES_DE_BANCO_DESCARTAVEL = new Set(["local", "teste"]);

export type AlvoDoComando = "local" | "producao";

export type MotivoDaGuarda =
  | "ref-errada"
  | "host-sem-ref"
  | "role-errado"
  | "comentario-errado"
  | "fora-do-local"
  | "url-invalida"
  | "papel-privilegiado"
  | "marcador-ausente"
  | "ambiente-producao"
  | "ator-divergente";

export type EndpointDeProducao = { forma: "direta" | "pooler"; papel: string };

export class RecusaDaGuarda extends Error {
  readonly motivo: MotivoDaGuarda;

  constructor(motivo: MotivoDaGuarda) {
    super(motivo);
    this.name = "RecusaDaGuarda";
    this.motivo = motivo;
  }
}

function hostNormalizado(host: string): string {
  return host.replace(/\.$/, "").toLowerCase();
}

/**
 * Produção só nas formas reais do Supabase: direta `db.<ref>.supabase.co` com papel simples,
 * ou pooler `aws-*.pooler.supabase.com` com usuário `<papel>.<ref>`.
 * O papel devolvido é o que a sessão tem de ser depois de conectar (a parte antes do ponto).
 */
export function endpointDeProducao(host: string, usuario: string, ref: string): EndpointDeProducao | "host-sem-ref" | "role-errado" {
  const nome = hostNormalizado(host);
  if (nome === `db.${ref}.supabase.co`) {
    if (!usuario || usuario.includes(".") || usuario !== PAPEL_DO_SEED) return "role-errado";
    return { forma: "direta", papel: usuario };
  }
  if (nome.endsWith(".pooler.supabase.com") && nome.startsWith("aws-")) {
    const sufixo = `.${ref}`;
    if (!usuario.endsWith(sufixo)) return "role-errado";
    const papel = usuario.slice(0, -sufixo.length);
    if (!papel || papel.includes(".") || papel !== PAPEL_DO_SEED) return "role-errado";
    return { forma: "pooler", papel };
  }
  return "host-sem-ref";
}

/**
 * Antes de conectar. A ref esperada vem do operador (SEED_REF_ESPERADA), nunca fixa no código.
 * Sem `--alvo=producao`, só loopback; o marcador do banco é conferido depois de conectar.
 */
export function conferirUrl(entrada: {
  alvo: AlvoDoComando;
  refDigitada?: string;
  refEsperada?: string;
  host: string | null;
  usuario: string;
}): { motivo: MotivoDaGuarda } | { motivo: null; papel: string } {
  switch (entrada.alvo) {
    case "local":
      if (!entrada.host || !HOSTS_DE_LOOPBACK.has(hostNormalizado(entrada.host))) return { motivo: "fora-do-local" };
      return { motivo: null, papel: entrada.usuario };
    case "producao": {
      if (!entrada.refEsperada || entrada.refDigitada !== entrada.refEsperada) return { motivo: "ref-errada" };
      if (!entrada.host) return { motivo: "host-sem-ref" };
      const endpoint = endpointDeProducao(entrada.host, entrada.usuario, entrada.refEsperada);
      if (endpoint === "host-sem-ref" || endpoint === "role-errado") return { motivo: endpoint };
      return { motivo: null, papel: endpoint.papel };
    }
    default: {
      const nunca: never = entrada.alvo;
      return nunca;
    }
  }
}

export function comentarioConfere(comentario: string | null): boolean {
  return comentario === COMENTARIO_DE_PRODUCAO;
}

/** A sessão de escrita em produção é o papel do seed, sem privilégio de superusuário. */
export function sessaoDeProducaoConfere(entrada: {
  sessionUser: string;
  papelEsperado: string;
  rolsuper: boolean;
  rolbypassrls: boolean;
  rolcreaterole: boolean;
}): MotivoDaGuarda | null {
  if (entrada.sessionUser !== entrada.papelEsperado || entrada.papelEsperado !== PAPEL_DO_SEED) return "role-errado";
  if (entrada.rolsuper || entrada.rolbypassrls || entrada.rolcreaterole) return "papel-privilegiado";
  return null;
}

/** Modo local: o catálogo do banco (setrole = 0) tem de dizer local ou teste. Produção nesse marcador recusa o túnel. */
export function marcadorLocalConfere(marcador: string | null): MotivoDaGuarda | null {
  if (marcador === "producao") return "ambiente-producao";
  if (!marcador || !MARCADORES_DE_BANCO_DESCARTAVEL.has(marcador)) return "marcador-ausente";
  return null;
}
