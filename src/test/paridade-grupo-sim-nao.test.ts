import { describe, expect, it } from "vitest";

import { atualizarAntesNoFormulario, descritoDoGrupo as descritoDaTela, textoNoCadastroAgora as textoDaTela } from "@/app/(time)/_componentes/ui/grupo-sim-nao";
import {
  atualizarAntesDoConflito,
  codificarBooleano,
  descritoDoGrupo as descritoDoDominio,
  textoNoCadastroAgora as textoDoDominio,
  type ValoresDosBooleanos,
} from "@/modules/pessoas/domain/patch-booleano";

// O lint de *.test.ts desliga no-restricted-imports (eslint.config.js). Fora de src/app e do módulo,
// este arquivo importa a cópia da tela e o domínio no mesmo caso.

class Campo {
  constructor(public value: string) {}
}

const HtmlInput = globalThis.HTMLInputElement;
if (typeof HtmlInput !== "function") {
  Object.defineProperty(globalThis, "HTMLInputElement", { value: Campo, configurable: true });
}

const CAMPOS = ["possuiCamiseta", "fezConfronto", "temCnpj"] as const;

type Antes = Record<(typeof CAMPOS)[number], string>;

function formulario(antes: Antes, depois: Antes) {
  const campos = new Map<string, Campo>();
  for (const campo of CAMPOS) {
    campos.set(`${campo}[antes]`, new Campo(antes[campo]));
    campos.set(`${campo}[depois]`, new Campo(depois[campo]));
  }
  return {
    campos,
    form: { elements: { namedItem: (nome: string) => campos.get(nome) ?? null } } as unknown as HTMLFormElement,
  };
}

function pelaTela(antes: Antes, depois: Antes, atuais: ValoresDosBooleanos) {
  const { campos, form } = formulario(antes, depois);
  const mudados = atualizarAntesNoFormulario(form, atuais);
  return {
    mudados,
    antes: Object.fromEntries(CAMPOS.map((campo) => [campo, campos.get(`${campo}[antes]`)!.value])),
    depois: Object.fromEntries(CAMPOS.map((campo) => [campo, campos.get(`${campo}[depois]`)!.value])),
  };
}

function peloDominio(antes: Antes, depois: Antes, atuais: ValoresDosBooleanos) {
  const oculto = { ...antes };
  const mudados = atualizarAntesDoConflito(
    atuais,
    (campo) => oculto[campo] ?? null,
    (campo, codigo) => {
      oculto[campo] = codigo;
    },
  );
  return { mudados, antes: oculto, depois };
}

const casos: { nome: string; antes: Antes; depois: Antes; atuais: ValoresDosBooleanos }[] = [
  {
    nome: "sim no lugar de nulo: o antes muda e o rascunho fica",
    antes: { possuiCamiseta: "null", fezConfronto: "false", temCnpj: "true" },
    depois: { possuiCamiseta: "true", fezConfronto: "false", temCnpj: "false" },
    atuais: { possuiCamiseta: true, fezConfronto: false, temCnpj: true },
  },
  {
    nome: "não: só o campo que mudou; o que já batia fica",
    antes: { possuiCamiseta: "false", fezConfronto: "null", temCnpj: "null" },
    depois: { possuiCamiseta: "true", fezConfronto: "true", temCnpj: "false" },
    atuais: { possuiCamiseta: false, fezConfronto: true, temCnpj: null },
  },
  {
    nome: "nulo no cadastro agora",
    antes: { possuiCamiseta: "true", fezConfronto: "false", temCnpj: "null" },
    depois: { possuiCamiseta: "false", fezConfronto: "true", temCnpj: "true" },
    atuais: { possuiCamiseta: null, fezConfronto: false, temCnpj: null },
  },
];

describe("paridade da cópia do grupo sim/não com o domínio", () => {
  it.each([true, false, null] as const)("o texto do valor %s é o mesmo", (valor) => {
    expect(textoDaTela(valor)).toBe(textoDoDominio(valor));
    expect(textoDaTela(valor)).toBe(valor === true ? "No cadastro agora: Sim" : valor === false ? "No cadastro agora: Não" : "No cadastro agora: não informado");
  });

  it("o aria-describedby é o mesmo, com e sem o erro", () => {
    expect(descritoDaTela("possuiCamiseta", false)).toBe(descritoDoDominio("possuiCamiseta", false));
    expect(descritoDaTela("temCnpj", true)).toBe(descritoDoDominio("temCnpj", true));
  });

  it.each(casos)("$nome", ({ antes, depois, atuais }) => {
    const tela = pelaTela(antes, depois, atuais);
    const dominio = peloDominio(antes, depois, atuais);
    expect(tela.mudados).toEqual(dominio.mudados);
    expect(tela.antes).toEqual(dominio.antes);
    expect(tela.depois).toEqual(dominio.depois);
    expect(tela.depois).toEqual(depois);
    for (const campo of CAMPOS) {
      if (tela.mudados.includes(campo)) expect(tela.antes[campo]).toBe(codificarBooleano(atuais[campo]));
      else expect(tela.antes[campo]).toBe(antes[campo]);
    }
  });
});
