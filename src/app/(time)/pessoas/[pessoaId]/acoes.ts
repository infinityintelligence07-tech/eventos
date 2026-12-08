"use server";

import { revalidatePath } from "next/cache";

import { executarAcao, type ResultadoAcao } from "@/app/(time)/_servidor/acao";
import { ConflitoDeVersaoError, RegraDeNegocioError } from "@/fluxos/_base";
import { definirFuncoes, salvarCoordenadas, salvarPerfilDoStaff, salvarVeiculo } from "@/fluxos/pessoas";
import { definirFuncoesSchema, MENSAGEM_CONFLITO_DO_CADASTRO, salvarCoordenadasSchema, salvarPerfilDoStaffSchema, salvarVeiculoSchema } from "@/modules/pessoas";

function revalidar(pessoaId: string) {
  revalidatePath("/pessoas");
  revalidatePath(`/pessoas/${pessoaId}`);
}

export async function salvarPerfilAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  const resultado = await executarAcao(form, salvarPerfilDoStaffSchema, "pessoas.editar", async (dados, ator) => {
    try {
      const { nome } = await salvarPerfilDoStaff(dados, ator, new Date());
      revalidar(dados.pessoaId);
      return `Camiseta e experiência de ${nome} atualizadas.`;
    } catch (erro: unknown) {
      if (erro instanceof ConflitoDeVersaoError) throw new RegraDeNegocioError(MENSAGEM_CONFLITO_DO_CADASTRO);
      throw erro;
    }
  });
  if (!resultado.ok && resultado.erro === MENSAGEM_CONFLITO_DO_CADASTRO) return { ...resultado, codigo: "CONFLITO" };
  return resultado;
}

export async function definirFuncoesAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, definirFuncoesSchema, "pessoas.editar", async (dados, ator) => {
    const { nome } = await definirFuncoes(dados, ator, new Date());
    revalidar(dados.pessoaId);
    return `Funções de ${nome} atualizadas.`;
  });
}

export async function salvarVeiculoAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, salvarVeiculoSchema, "pessoas.editar", async (dados, ator) => {
    const { nome, temCarro } = await salvarVeiculo(dados, ator, new Date());
    revalidar(dados.pessoaId);
    return temCarro ? `Veículo de ${nome} atualizado.` : `${nome} ficou sem carro cadastrado.`;
  });
}

export async function salvarCoordenadasAcao(_estado: ResultadoAcao, form: FormData): Promise<ResultadoAcao> {
  return executarAcao(form, salvarCoordenadasSchema, "pessoas.editar", async (dados, ator) => {
    const { nome } = await salvarCoordenadas(dados, ator, new Date());
    revalidar(dados.pessoaId);
    return `Localização de ${nome} atualizada.`;
  });
}
