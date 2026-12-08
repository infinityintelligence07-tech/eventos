// Grupo A (ADR 0015, em revisão): camiseta, Confronto e CNPJ. O cliente manda só o que mudou, com o valor
// que a tela mostrou (`antes`) e o novo (`depois`). O servidor ignora `antes === depois`.

export const CAMPOS_BOOLEANOS = ["possuiCamiseta", "fezConfronto", "temCnpj"] as const;

export type CampoBooleano = (typeof CAMPOS_BOOLEANOS)[number];

export type AlteracaoDeBooleano = { antes: boolean | null; depois: boolean | null };

export type AlteracaoEfetiva = { campo: CampoBooleano; antes: boolean | null; depois: boolean | null };

const CONHECIDOS = new Set<string>(CAMPOS_BOOLEANOS);

export class CampoDesconhecidoError extends Error {
  constructor(readonly campos: readonly string[]) {
    super("campo desconhecido");
    this.name = "CampoDesconhecidoError";
  }
}

/** Compare-and-set não achou o `antes`: outra gravação chegou antes. O fluxo traduz para 409. */
export class ConflitoDeCadastroError extends Error {
  constructor() {
    super("o cadastro mudou");
    this.name = "ConflitoDeCadastroError";
  }
}

/** Nenhum campo mudou: a transação não grava e não registra. */
export class NadaAlteradoError extends Error {
  constructor(readonly nome: string) {
    super("nada alterado");
    this.name = "NadaAlteradoError";
  }
}

export function corpoVazio(patch: object): boolean {
  return Object.keys(patch).length === 0;
}

export type ValoresDosBooleanos = Record<CampoBooleano, boolean | null>;

/** 409 de quem edita o próprio cadastro. Não promete que a tela já foi atualizada. */
export const MENSAGEM_CONFLITO_DO_TITULAR =
  "Outra pessoa alterou o seu cadastro enquanto você editava, então nada foi salvo. Confira os dados atuais e salve de novo. O que você escolheu continua na tela.";

/** 409 de quem do time edita outra pessoa. Sem nome, o alvo é "o cadastro desta pessoa". */
export function mensagemConflitoDoTime(nome: string | null | undefined): string {
  const alvo = nome?.trim() ? `o cadastro de ${nome.trim()}` : "o cadastro desta pessoa";
  return `Outra pessoa alterou ${alvo} enquanto você editava, então nada foi salvo. Confira os dados atuais e salve de novo. O que você escolheu continua na tela.`;
}

/** O que o leitor de tela e o campo mostram depois do 409, sem apagar o rascunho. */
export function textoNoCadastroAgora(valor: boolean | null): string {
  const rotulo = valor === true ? "Sim" : valor === false ? "Não" : "não informado";
  return `No cadastro agora: ${rotulo}`;
}

/** `aria-describedby` do grupo: o estado ("não informado" ou o valor atual), a ajuda e, no 422, o erro. */
export function descritoDoGrupo(nome: string, temErro: boolean): string {
  const ids = [`${nome}-estado`, `${nome}-ajuda`];
  if (temErro) ids.push(`${nome}-erro`);
  return ids.join(" ");
}

/**
 * Troca o `antes` pelo valor que está no cadastro agora. O `depois` (o rascunho) fica.
 * Devolve os campos em que o `antes` mudou.
 */
export function atualizarAntesDoConflito(
  atuais: ValoresDosBooleanos,
  ler: (campo: CampoBooleano) => string | null,
  gravar: (campo: CampoBooleano, codigo: "true" | "false" | "null") => void,
): CampoBooleano[] {
  const mudados: CampoBooleano[] = [];
  for (const campo of CAMPOS_BOOLEANOS) {
    const atual = ler(campo);
    if (atual === null) continue;
    const codigo = codificarBooleano(atuais[campo]);
    if (atual === codigo) continue;
    gravar(campo, codigo);
    mudados.push(campo);
  }
  return mudados;
}

/** O mesmo `atualizarAntesDoConflito`, em cima do FormData que a action recebe. */
export function atualizarAntesNoFormData(form: FormData, atuais: ValoresDosBooleanos): CampoBooleano[] {
  return atualizarAntesDoConflito(
    atuais,
    (campo) => {
      const valor = form.get(`${campo}[antes]`);
      return typeof valor === "string" ? valor : null;
    },
    (campo, codigo) => {
      form.set(`${campo}[antes]`, codigo);
    },
  );
}

/** Nomes dos campos em que `antes` e `depois` diferem. Campo fora dos três booleanos é recusado. */
export function alteracoesEfetivas(patch: Partial<Record<CampoBooleano, AlteracaoDeBooleano>>): AlteracaoEfetiva[] {
  const desconhecidos = Object.keys(patch).filter((campo) => !CONHECIDOS.has(campo));
  if (desconhecidos.length > 0) throw new CampoDesconhecidoError(desconhecidos);
  const efetivas: AlteracaoEfetiva[] = [];
  for (const campo of CAMPOS_BOOLEANOS) {
    const alteracao = patch[campo];
    if (!alteracao || alteracao.antes === alteracao.depois) continue;
    efetivas.push({ campo, antes: alteracao.antes, depois: alteracao.depois });
  }
  return efetivas;
}

/** Valor do campo oculto do formulário. `null` não pode ir vazio: o leitor do formulário descarta texto vazio. */
export function codificarBooleano(valor: boolean | null): "true" | "false" | "null" {
  if (valor === true) return "true";
  if (valor === false) return "false";
  return "null";
}
