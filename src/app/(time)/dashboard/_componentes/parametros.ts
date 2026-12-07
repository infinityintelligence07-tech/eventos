export type Parametros = Record<string, string | string[] | undefined>;

export const texto = (valor: string | string[] | undefined): string | undefined => (typeof valor === "string" ? valor : undefined);

/** Endereço da própria tela com os parâmetros atuais e as mudanças pedidas (nulo tira o parâmetro). */
export function enderecoCom(caminho: string, parametros: Parametros, mudancas: Record<string, string | null>, ancora?: string): string {
  const proximos = new URLSearchParams();
  for (const [nome, valor] of Object.entries(parametros)) {
    if (typeof valor === "string" && valor) proximos.set(nome, valor);
  }
  for (const [nome, valor] of Object.entries(mudancas)) {
    if (valor) proximos.set(nome, valor);
    else proximos.delete(nome);
  }
  const consulta = proximos.toString();
  return `${caminho}${consulta ? `?${consulta}` : ""}${ancora ? `#${ancora}` : ""}`;
}
