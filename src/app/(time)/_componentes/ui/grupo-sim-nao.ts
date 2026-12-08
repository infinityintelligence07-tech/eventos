// Funções puras da tela. A troca do `antes` no teste de página usa a mesma regra em
// `@/modules/pessoas` (`atualizarAntesDoConflito`): campo ausente fica, o `depois` não muda.

const CAMPOS = ["possuiCamiseta", "fezConfronto", "temCnpj"] as const;

export type CampoDoGrupo = (typeof CAMPOS)[number];
export type ValoresDoGrupo = Record<CampoDoGrupo, boolean | null>;

export function textoNoCadastroAgora(valor: boolean | null): string {
  const rotulo = valor === true ? "Sim" : valor === false ? "Não" : "não informado";
  return `No cadastro agora: ${rotulo}`;
}

export function descritoDoGrupo(nome: string, temErro: boolean): string {
  const ids = [`${nome}-estado`, `${nome}-ajuda`];
  if (temErro) ids.push(`${nome}-erro`);
  return ids.join(" ");
}

function codigo(valor: boolean | null): "true" | "false" | "null" {
  if (valor === true) return "true";
  if (valor === false) return "false";
  return "null";
}

export function atualizarAntesNoFormulario(form: HTMLFormElement, atuais: ValoresDoGrupo): CampoDoGrupo[] {
  const mudados: CampoDoGrupo[] = [];
  for (const campo of CAMPOS) {
    const elemento = form.elements.namedItem(`${campo}[antes]`);
    if (!(elemento instanceof HTMLInputElement)) continue;
    const proximo = codigo(atuais[campo]);
    if (elemento.value === proximo) continue;
    elemento.value = proximo;
    mudados.push(campo);
  }
  return mudados;
}
