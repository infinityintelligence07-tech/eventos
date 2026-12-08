/** Ref do projeto iam-pessoas. A confirmação digitada tem de ser igual a isto; o código não a assume sozinho. */
export const REF_DA_PRODUCAO = "rpnyvqinqdvqwripqlxj";

/** Comentário do papel app_eventos que marca o cluster de produção (docs/10). */
export const COMENTARIO_DE_PRODUCAO = "eventos.ambiente=producao";

export const PAPEL_DO_SEED = "app_eventos_seed";
export const PAPEL_MARCADOR = "app_eventos";

export const HOSTS_DE_LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export type AlvoDoComando = "local" | "producao";

export type MotivoDaGuarda = "ref-errada" | "host-sem-ref" | "role-errado" | "comentario-errado" | "fora-do-local" | "url-invalida";

export class RecusaDaGuarda extends Error {
  readonly motivo: MotivoDaGuarda;

  constructor(motivo: MotivoDaGuarda) {
    super(motivo);
    this.name = "RecusaDaGuarda";
    this.motivo = motivo;
  }
}

/**
 * Antes de conectar. Em produção, a ref digitada, o host e o usuário da URL têm de bater com a ref.
 * Sem `--alvo=producao`, só loopback.
 */
export function conferirUrl(entrada: { alvo: AlvoDoComando; refDigitada?: string; host: string | null; usuario: string }): MotivoDaGuarda | null {
  switch (entrada.alvo) {
    case "local":
      if (!entrada.host || !HOSTS_DE_LOOPBACK.has(entrada.host)) return "fora-do-local";
      return null;
    case "producao":
      if (entrada.refDigitada !== REF_DA_PRODUCAO) return "ref-errada";
      if (!entrada.host?.includes(REF_DA_PRODUCAO)) return "host-sem-ref";
      if (!entrada.usuario.includes(REF_DA_PRODUCAO)) return "role-errado";
      return null;
    default: {
      const nunca: never = entrada.alvo;
      return nunca;
    }
  }
}

export function comentarioConfere(comentario: string | null): boolean {
  return comentario === COMENTARIO_DE_PRODUCAO;
}
