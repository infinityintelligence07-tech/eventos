import { z } from "zod";

import type { ModeloDeCamiseta, NivelNaFuncao, Sexo, TamanhoDeCamiseta } from "./cadastro";
import { alteracaoDeBooleanoSchema, comBordaDoPatch } from "./schemas";

// "Meu cadastro" (docs/10): o próprio staff completa o que o Eventos precisa. Só os dados dele, decididos no servidor
// pela sessão (nunca um id vindo do formulário). Rua e número viram coordenada e não ficam gravados (minimização).

const texto = (maximo: number) =>
  z
    .string()
    .max(maximo, `Até ${maximo} caracteres.`)
    .optional()
    .transform((valor) => valor?.trim().replace(/\s+/g, " ") || null);

/** "10,5" ou "10.5". */
const consumo = z
  .string()
  .max(10)
  .optional()
  .transform((valor, contexto) => {
    const limpo = valor?.trim();
    if (!limpo) return null;
    const numero = Number(limpo.replace(",", "."));
    if (!/^\d+([.,]\d+)?$/.test(limpo) || numero <= 0 || numero >= 100) {
      contexto.addIssue({ code: "custom", message: "Informe o consumo em km por litro (ex.: 10,5)." });
      return z.NEVER;
    }
    return numero;
  });

const meuCadastroInterno = z
  .strictObject({
    poloCodigo: z.string().trim().min(1, "Escolha o seu polo.").max(10),
    sexo: z.enum(["F", "M"] satisfies Sexo[], { message: "Escolha uma opção." }),
    camisetaModelo: z.enum(["CAMISETA", "BABY_LOOK"] satisfies ModeloDeCamiseta[], { message: "Escolha o modelo." }),
    camisetaTamanho: z.enum(["PP", "P", "M", "G", "GG", "XG", "G1"] satisfies TamanhoDeCamiseta[], { message: "Escolha o tamanho." }),
    funcoes: z.array(z.uuid()).max(30),
    cep: z
      .string()
      .optional()
      .transform((valor) => valor?.replace(/\D/g, "") || null)
      .pipe(z.string().regex(/^\d{8}$/, "CEP com 8 números.").nullable()),
    logradouro: texto(150),
    numero: texto(20),
    bairro: texto(80),
    cidade: texto(80),
    uf: z
      .string()
      .optional()
      .transform((valor) => valor?.trim().toUpperCase() || null)
      .pipe(z.string().regex(/^[A-Z]{2}$/, "UF com 2 letras.").nullable()),
    temCarro: z.enum(["SIM", "NAO"], { message: "Diga se tem carro." }),
    lugares: z
      .string()
      .optional()
      .transform((valor) => (valor?.trim() ? Number(valor) : null))
      .pipe(z.number().int("Use um número inteiro.").min(1, "De 1 a 8 lugares.").max(8, "De 1 a 8 lugares.").nullable()),
    consumoKmL: consumo,
    possuiCamiseta: alteracaoDeBooleanoSchema.optional(),
    fezConfronto: alteracaoDeBooleanoSchema.optional(),
    temCnpj: alteracaoDeBooleanoSchema.optional(),
  })
  .superRefine((dados, contexto) => {
    if (dados.temCarro === "SIM" && dados.lugares === null) {
      contexto.addIssue({ code: "custom", path: ["lugares"], message: "Quantos passageiros cabem no carro?" });
    }
    if (!dados.cidade) contexto.addIssue({ code: "custom", path: ["cidade"], message: "Informe a cidade." });
    if (!dados.uf) contexto.addIssue({ code: "custom", path: ["uf"], message: "Informe a UF." });
  });

export const meuCadastroSchema = comBordaDoPatch(meuCadastroInterno, [
  "poloCodigo",
  "sexo",
  "camisetaModelo",
  "camisetaTamanho",
  "funcoes",
  "cep",
  "logradouro",
  "numero",
  "bairro",
  "cidade",
  "uf",
  "temCarro",
  "lugares",
  "consumoKmL",
  "possuiCamiseta",
  "fezConfronto",
  "temCnpj",
]);

export type MeuCadastro = z.output<typeof meuCadastroSchema>;

export type FuncaoDoStaff = { funcaoId: string; nivel: NivelNaFuncao };

/**
 * O staff sugere, o time confirma: o que ele marca e ainda não tinha entra como TRAINEE; o que o time já habilitou
 * fica (mesmo desmarcado); TRAINEE desmarcado sai.
 */
export function funcoesDepoisDoStaff(atuais: readonly FuncaoDoStaff[], marcadas: readonly string[]): FuncaoDoStaff[] {
  const marcadasSet = new Set(marcadas);
  const mantidas = atuais.filter((funcao) => funcao.nivel === "HABILITADO" || marcadasSet.has(funcao.funcaoId));
  const ja = new Set(atuais.map((funcao) => funcao.funcaoId));
  const novas = [...marcadasSet].filter((funcaoId) => !ja.has(funcaoId)).map((funcaoId) => ({ funcaoId, nivel: "TRAINEE" as const }));
  return [...mantidas, ...novas];
}

/** O que pedir ao mapa (docs/10). */
export type PedidoDeLocalizacao =
  | { tipo: "ENDERECO"; rua: string; numero: string; cidade: string; uf: string; cep: string | null }
  | { tipo: "CEP"; cep: string };

/**
 * Com rua e número: o endereço (e o CEP como reserva). Sem rua e número: o ponto do CEP só para quem ainda não tem
 * localização (não troca uma coordenada pelo endereço por outra só do CEP). Nulo = não recalcular.
 */
export function pedidoDeLocalizacao(
  dados: Pick<MeuCadastro, "logradouro" | "numero" | "cidade" | "uf" | "cep">,
  jaTemLocalizacao: boolean,
): PedidoDeLocalizacao | null {
  if (dados.logradouro && dados.numero && dados.cidade && dados.uf) {
    return { tipo: "ENDERECO", rua: dados.logradouro, numero: dados.numero, cidade: dados.cidade, uf: dados.uf, cep: dados.cep };
  }
  if (dados.cep && !jaTemLocalizacao) return { tipo: "CEP", cep: dados.cep };
  return null;
}
