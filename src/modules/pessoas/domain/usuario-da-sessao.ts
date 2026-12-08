declare const marcaUsuarioIdDaSessao: unique symbol;

/**
 * `core.usuario.id` resolvido por `staffDaIdentidade` a partir da sessão.
 * Uma string solta (query, body, header, cookie) não é atribuível a este tipo.
 */
export type UsuarioIdDaSessao = string & { readonly [marcaUsuarioIdDaSessao]: true };
